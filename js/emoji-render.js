/*
 * Emoji rendering abstraction.
 *
 * Two back-ends share one interface so the rest of the app never cares which is active:
 *
 *   'image'   — draw the bundled Noto Color Emoji SVGs in assets/emoji/ (the flat set
 *               Android used from 2020 to 2026). The same on every device.
 *   'native'  — draw the emoji with the system emoji font (Apple Color Emoji on iOS and
 *               macOS, Segoe UI Emoji on Windows, whatever Android ships).
 *
 * Switching back-ends never touches the document model: a layer only ever stores the
 * emoji character itself.
 */
(function (global) {
  'use strict';

  const BASE = 100;                       // metrics are measured once at this size
  const NATIVE_FONT =
    '"Apple Color Emoji","Noto Color Emoji","Segoe UI Emoji","Segoe UI Symbol","Twemoji Mozilla",sans-serif';

  /* Bitmap sizes an emoji is rasterised at. An SVG handed straight to drawImage is
     re-rendered from its paths on every call in some engines, which is far too slow
     for thirty layers at sixty frames a second, so each emoji is drawn through a
     bitmap at the next size up and that bitmap is reused. */
  const BUCKETS = [48, 96, 192, 384, 768, 1536];
  const COARSE = !!(window.matchMedia && window.matchMedia('(pointer:coarse)').matches);
  const RASTER_MAX = COARSE ? 768 : 1536;
  const RASTER_BUDGET = COARSE ? 9e6 : 30e6;      // pixels held across all bitmaps

  const meas = document.createElement('canvas').getContext('2d');

  const metricCache = new Map();   // char -> {w,h,ox,oy}  (normalised to size 1)
  const imgCache = new Map();      // char -> {img|null, state:'loading'|'ok'|'fail'}
  const rasters = new Map();       // char@bucket -> canvas, in least-recently-used order
  let rasterPx = 0;
  let readyCb = null;
  let readyQueued = false;

  /* Many images finish loading in the same moment; repaint once for all of them. */
  function notify() {
    if (!readyCb || readyQueued) return;
    readyQueued = true;
    requestAnimationFrame(() => { readyQueued = false; readyCb(); });
  }

  function dropRasters() { rasters.clear(); rasterPx = 0; }

  function raster(ch, img, want) {
    let bucket = RASTER_MAX;
    for (let i = 0; i < BUCKETS.length; i++) {
      if (BUCKETS[i] >= want || BUCKETS[i] >= RASTER_MAX) { bucket = Math.min(BUCKETS[i], RASTER_MAX); break; }
    }
    const key = ch + '@' + bucket;
    let c = rasters.get(key);
    if (c) {                                  // refresh its place in the LRU order
      rasters.delete(key);
      rasters.set(key, c);
      return c;
    }
    c = document.createElement('canvas');
    c.width = c.height = bucket;
    try {
      c.getContext('2d').drawImage(img, 0, 0, bucket, bucket);
    } catch (e) { return null; }
    rasters.set(key, c);
    rasterPx += bucket * bucket;
    while (rasterPx > RASTER_BUDGET && rasters.size > 1) {
      const oldest = rasters.keys().next().value;
      const old = rasters.get(oldest);
      rasterPx -= old.width * old.height;
      old.width = old.height = 0;             // hand the memory back promptly
      rasters.delete(oldest);
    }
    return c;
  }

  const ER = {
    mode: 'native',
    nativeFont: NATIVE_FONT,
    /* image pack config */
    pack: {
      dir: 'assets/emoji/',
      ext: 'svg',
      prefix: 'emoji_u',
      sep: '_',
      stripFE0F: true
    },

    /**
     * Noto wherever the page is served, the system font when the file is opened
     * straight from disk: images loaded over file:// taint the canvas, and PNG
     * export has to keep working for a double-clicked index.html.
     */
    defaultMode() { return location.protocol === 'file:' ? 'native' : 'image'; },

    onReady(cb) { readyCb = cb; },

    setMode(mode) {
      ER.mode = mode === 'image' ? 'image' : 'native';
      imgCache.clear();
      metricCache.clear();
      dropRasters();
      notify();
    },

    setPack(cfg) {
      Object.assign(ER.pack, cfg || {});
      imgCache.clear();
      dropRasters();
      notify();
    },

    font(size) { return size + 'px ' + ER.nativeFont; },

    /* ── file names for the image pack ──────────────────────────────── */
    /** Noto names: lower-case hex, at least four digits, U+FE0F dropped. */
    candidates(ch) {
      const cps = U.codepoints(ch).map(c => c.padStart(4, '0'));
      const join = list => list.join(ER.pack.sep);
      const slim = cps.filter(c => c !== 'fe0f');
      const names = ER.pack.stripFE0F ? [join(slim), join(cps)] : [join(cps), join(slim)];
      /* a few multi-person emoji have no single-tone drawing: fall back to the plain one */
      const untoned = slim.filter(c => !/^1f3f[b-f]$/.test(c));
      if (untoned.length !== slim.length) names.push(join(untoned));
      const seen = new Set();
      return names.filter(n => n && !seen.has(n) && seen.add(n))
        .map(n => ER.pack.dir + ER.pack.prefix + n + '.' + ER.pack.ext);
    },

    image(ch) {
      let rec = imgCache.get(ch);
      if (rec) return rec.state === 'ok' ? rec.img : null;

      const urls = ER.candidates(ch);
      rec = { img: null, state: 'loading' };
      imgCache.set(ch, rec);

      let i = 0;
      const tryNext = () => {
        if (i >= urls.length) { rec.state = 'fail'; notify(); return; }
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => { rec.img = img; rec.state = 'ok'; notify(); };
        img.onerror = () => { i++; tryNext(); };
        img.src = urls[i];
      };
      tryNext();
      return null;
    },

    /** True when `g` should be drawn from the pack and its image has arrived. */
    inline(g) {
      return ER.mode === 'image' && U.isEmoji(g) && !!ER.image(g);
    },

    /**
     * A DOM node showing `ch` in the active set: an <img> from the pack, or plain
     * text for the system font (and for anything the pack does not have).
     */
    node(ch) {
      if (ER.mode !== 'image') return document.createTextNode(ch);
      const known = imgCache.get(ch);
      if (known && known.state === 'fail') return document.createTextNode(ch);

      const urls = ER.candidates(ch);
      const img = document.createElement('img');
      img.className = 'emo';
      img.alt = ch;
      img.draggable = false;
      img.loading = 'lazy';
      img.decoding = 'async';
      let i = 0;
      img.onerror = () => {
        i++;
        if (i < urls.length) img.src = urls[i];
        else if (img.parentNode) img.replaceWith(document.createTextNode(ch));
      };
      img.src = urls[0];
      return img;
    },

    /* ── metrics (normalised: multiply by the layer's size) ─────────── */
    metrics(ch) {
      if (ER.mode === 'image' && ER.image(ch)) {
        return { w: 1, h: 1, ox: -0.5, oy: -0.5, img: true };
      }
      const hit = metricCache.get(ch);
      if (hit) return hit;

      meas.font = ER.font(BASE);
      meas.textAlign = 'left';
      meas.textBaseline = 'alphabetic';
      let m;
      try { m = meas.measureText(ch); } catch (e) { m = null; }

      let out;
      if (m && (m.actualBoundingBoxAscent || m.actualBoundingBoxDescent)) {
        const left = m.actualBoundingBoxLeft || 0;
        const right = m.actualBoundingBoxRight || m.width;
        const asc = m.actualBoundingBoxAscent || 0;
        const desc = m.actualBoundingBoxDescent || 0;
        out = {
          w: (left + right) / BASE,
          h: (asc + desc) / BASE,
          ox: -(right - left) / 2 / BASE,
          oy: -(desc - asc) / 2 / BASE
        };
      } else {
        const w = (m ? m.width : BASE) / BASE;
        out = { w: w, h: 1, ox: -w / 2, oy: 0.35 };
      }
      if (!(out.w > 0.02)) { out.w = 1; out.ox = -0.5; }
      if (!(out.h > 0.02)) { out.h = 1; out.oy = 0.35; }
      metricCache.set(ch, out);
      return out;
    },

    /** Bounding box, in px, for an emoji drawn at `size`, centred on its own origin. */
    box(ch, size) {
      const m = ER.metrics(ch);
      return { w: m.w * size, h: m.h * size };
    },

    /** Draw `ch` centred at the current transform origin. */
    draw(ctx, ch, size) {
      if (ER.mode === 'image') {
        const img = ER.image(ch);
        if (img) {
          /* how many device pixels the emoji will really cover under this transform */
          let want = size;
          if (ctx.getTransform) {
            const t = ctx.getTransform();
            want = size * Math.max(Math.hypot(t.a, t.b), Math.hypot(t.c, t.d));
          }
          const bmp = raster(ch, img, want);
          ctx.drawImage(bmp || img, -size / 2, -size / 2, size, size);
          return;
        }
        /* not loaded (yet), or not in the pack → the system font, so nothing disappears */
      }
      const m = ER.metrics(ch);
      ctx.font = ER.font(size);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(ch, m.ox * size, m.oy * size);
    }
  };

  global.EmojiRender = ER;
})(window);
