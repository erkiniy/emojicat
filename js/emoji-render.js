/*
 * Emoji rendering abstraction.
 *
 * Two back-ends share one interface so the whole app never cares which is active:
 *
 *   'native'  — draw the emoji with the system emoji font (Apple Color Emoji on macOS,
 *               Noto Color Emoji on Linux/Android, Segoe UI Emoji on Windows).
 *   'image'   — draw PNG/SVG files from a local folder, e.g. a Noto (Google/Android)
 *               emoji pack dropped into assets/emoji/.  See README.md.
 *
 * Switching back-ends never touches the document model: a layer only ever stores the
 * emoji character itself.
 */
(function (global) {
  'use strict';

  const BASE = 100;                       // metrics are measured once at this size
  const NATIVE_FONT =
    '"Apple Color Emoji","Noto Color Emoji","Segoe UI Emoji","Segoe UI Symbol","Twemoji Mozilla",sans-serif';

  const meas = document.createElement('canvas').getContext('2d');

  const metricCache = new Map();   // char -> {w,h,ox,oy}  (normalised to size 1)
  const imgCache = new Map();      // char -> {img|null, state:'loading'|'ok'|'fail'}
  let readyCb = null;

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

    onReady(cb) { readyCb = cb; },

    setMode(mode) {
      ER.mode = mode === 'image' ? 'image' : 'native';
      imgCache.clear();
      metricCache.clear();
      if (readyCb) readyCb();
    },

    setPack(cfg) {
      Object.assign(ER.pack, cfg || {});
      imgCache.clear();
      if (readyCb) readyCb();
    },

    font(size) { return size + 'px ' + ER.nativeFont; },

    /* ── file names for the image pack ──────────────────────────────── */
    candidates(ch) {
      const cps = U.codepoints(ch);
      const full = cps.join(ER.pack.sep);
      const slim = cps.filter(c => c !== 'fe0f').join(ER.pack.sep);
      const names = ER.pack.stripFE0F ? [slim, full] : [full, slim];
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
        if (i >= urls.length) { rec.state = 'fail'; return; }
        const img = new Image();
        img.onload = () => { rec.img = img; rec.state = 'ok'; if (readyCb) readyCb(); };
        img.onerror = () => { i++; tryNext(); };
        img.src = urls[i];
      };
      tryNext();
      return null;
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
          ctx.drawImage(img, -size / 2, -size / 2, size, size);
          return;
        }
        /* not downloaded (yet) → fall back to the system font so nothing disappears */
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
