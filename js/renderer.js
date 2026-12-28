/*
 * Canvas rendering + geometry.
 *
 * Every layer is drawn as:   translate(x,y) → rotate → scale(sx*flip, sy*flip) → draw centred.
 * Geometry helpers return doc-space coordinates; the overlay converts them to screen space.
 */
(function (global) {
  'use strict';

  const HANDLE = 7;          // half-size of a transform handle, in screen px
  const ROT_GAP = 26;        // distance of the rotate handle above the box, screen px
  const ROT_GAP_TOUCH = 36;  // the same for a finger, clear of the corner handles
  const TOUCH_PAD = 14;      // how far outside the artwork a finger's frame sits, screen px
  const TOUCH_MIN = 30;      // least half-size of that frame, so its corners never crowd a small item
  const RING = 16;           // silhouette copies used to draw a sticker outline
  const EMOJI_ADVANCE = 1.06; // width of an emoji picture inside text, in ems
  /* a text's background box, after the Telegram story editor: white or black at 75%,
     or a colour of its own at full strength, until the opacity is changed; a quarter of
     an em either side of each line, corners a fifth of the line height */
  const TEXT_BG_BASE = { light: '#ffffff', dark: '#000000' };
  const TEXT_BG_PAD = 0.24;

  /* Reused scratch canvases for the effects that need an offscreen pass. */
  const scratch = [0, 1, 2].map(() => document.createElement('canvas'));
  function scratchAt(i, w, h) {
    const c = scratch[i];
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    else c.getContext('2d').clearRect(0, 0, w, h);
    return c;
  }
  /* Decoded bitmaps, keyed by their data URL. */
  const bitmaps = new Map();
  function bitmap(src, onLoad) {
    if (!src) return null;
    let rec = bitmaps.get(src);
    if (rec) return rec.ok ? rec.img : null;
    const img = new Image();
    rec = { img: img, ok: false };
    bitmaps.set(src, rec);
    img.onload = () => { rec.ok = true; if (onLoad) onLoad(); };
    img.onerror = () => { rec.ok = false; };
    img.src = src;
    return null;
  }

  function rgba(hex, a) {
    const h = (hex || '#000000').replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  const R = {
    board: null, overlay: null, holder: null,
    bctx: null, octx: null,
    zoom: 1, autoFit: true, touchMode: !!(window.matchMedia && window.matchMedia('(pointer:coarse)').matches), dpr: Math.min(window.devicePixelRatio || 1, 2),
    guides: [],              // {type:'v'|'h', at:number} drawn while dragging
    marquee: null,           // {x0,y0,x1,y1} in doc space

    init(board, overlay, holder) {
      this.board = board; this.overlay = overlay; this.holder = holder;
      this.bctx = board.getContext('2d');
      this.octx = overlay.getContext('2d');
      EmojiRender.onReady(() => this.paint());
    },

    /* ── sizing ─────────────────────────────────────────────────────── */
    resize() {
      const d = Store.doc, z = this.zoom, dpr = this.dpr;
      const cssW = Math.round(d.width * z), cssH = Math.round(d.height * z);
      [this.board, this.overlay].forEach(c => {
        c.width = Math.round(cssW * dpr);
        c.height = Math.round(cssH * dpr);
        c.style.width = cssW + 'px';
        c.style.height = cssH + 'px';
      });
      this.holder.style.width = cssW + 'px';
      this.holder.style.height = cssH + 'px';
    },

    setZoom(z, keepAutoFit, noAnchor) {
      if (!keepAutoFit) this.autoFit = false;
      if (noAnchor) {
        this.zoom = U.clamp(z, 0.05, 6);
        this.resize();
        this.paint();
        const l2 = document.getElementById('zoomLabel');
        if (l2) l2.textContent = Math.round(this.zoom * 100) + '%';
        return;
      }

      /* keep whatever was in the middle of the view in the middle */
      const st = this.holder ? this.holder.parentElement : null;
      const anchor = p => (st && st['scroll' + p] > st['client' + p])
        ? (st['scroll' + (p === 'Width' ? 'Left' : 'Top')] + st['client' + p] / 2) / st['scroll' + p]
        : 0.5;
      const ax = anchor('Width'), ay = anchor('Height');

      this.zoom = U.clamp(z, 0.05, 6);
      this.resize();
      this.paint();

      if (st) {
        st.scrollLeft = ax * st.scrollWidth - st.clientWidth / 2;
        st.scrollTop = ay * st.scrollHeight - st.clientHeight / 2;
      }
      const lbl = document.getElementById('zoomLabel');
      if (lbl) lbl.textContent = Math.round(this.zoom * 100) + '%';
    },

    /** Scale the canvas to the window. Retries while the stage is still laying out. */
    fit(stage, tries) {
      this.autoFit = true;
      /* phones run the canvas edge to edge, with the controls floating over it */
      const pad = (window.Mobile && Mobile.on) ? 0 : Math.min(56, Math.max(16, stage.clientWidth * 0.07));
      const w = stage.clientWidth - pad, h = stage.clientHeight - pad;
      if ((w < 80 || h < 80) && (tries || 0) < 12) {
        requestAnimationFrame(() => this.fit(stage, (tries || 0) + 1));
        return;
      }
      this.setZoom(Math.min(w / Store.doc.width, h / Store.doc.height, 2), true);
    },

    /* ── coordinate conversion ──────────────────────────────────────── */
    toDoc(clientX, clientY) {
      const r = this.overlay.getBoundingClientRect();
      return { x: (clientX - r.left) / this.zoom, y: (clientY - r.top) / this.zoom };
    },

    /* ── per-layer geometry ─────────────────────────────────────────── */
    textFont(l) {
      return (l.italic ? 'italic ' : '') + (l.weight || 400) + ' ' + l.size + 'px ' + l.font;
    },

    textLines(l) { return String(l.text == null ? '' : l.text).split('\n'); },

    /** Unrotated, unscaled size of the layer's artwork, in doc px. */
    localBox(l) {
      if (l.type === 'image') {
        const ratio = (l.ih && l.iw) ? l.ih / l.iw : 1;
        return { w: Math.max(l.size, 2), h: Math.max(l.size * ratio, 2) };
      }
      if (l.type === 'emoji') {
        const b = EmojiRender.box(l.char, l.size);
        return { w: Math.max(b.w, 1), h: Math.max(b.h, 1) };
      }
      const ctx = this.bctx;
      ctx.save();
      ctx.font = this.textFont(l);
      const lines = this.textLines(l);
      let w = 0;
      lines.forEach(line => { w = Math.max(w, this.measureLine(ctx, line, l.tracking || 0, l.size)); });
      ctx.restore();
      const lh = l.size * 1.16;
      const pad = (l.stroke || 0) + (l.thick || 0) * l.size;
      const bgPad = this.textBgFill(l.bg, l.bgColor, l.bgAlpha) ? 2 * TEXT_BG_PAD * l.size : 0;
      return { w: Math.max(w + Math.max(pad, bgPad), 4), h: Math.max(lines.length * lh + pad, 4) };
    },

    /**
     * One line of a text layer as drawable pieces, measured in the current font.
     * Emoji that the pack can supply are set as one-em pictures instead of being
     * left to the system font, so a caption shows the same emoji as the canvas.
     */
    layoutLine(ctx, line, size) {
      return U.graphemes(line).map(g => {
        const emoji = EmojiRender.inline(g);
        return { g: g, emoji: emoji, w: emoji ? size * EMOJI_ADVANCE : ctx.measureText(g).width };
      });
    },

    lineWidth(parts, tracking) {
      let w = 0;
      parts.forEach(p => { w += p.w; });
      return parts.length > 1 ? w + tracking * (parts.length - 1) : w;
    },

    measureLine(ctx, line, tracking, size) {
      return this.lineWidth(this.layoutLine(ctx, line, size), tracking);
    },

    /** Final on-canvas size including scale. */
    size(l) {
      const b = this.localBox(l);
      return { w: b.w * (l.sx || 1), h: b.h * (l.sy || 1) };
    },

    /** The four rotated corners of a layer, doc space, clockwise from top-left. */
    corners(l) {
      const s = this.size(l), rad = U.deg2rad(l.rotation || 0);
      const hw = s.w / 2, hh = s.h / 2;
      return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(p => {
        const c = Math.cos(rad), si = Math.sin(rad);
        return { x: l.x + p[0] * c - p[1] * si, y: l.y + p[0] * si + p[1] * c };
      });
    },

    /** Axis-aligned bounds of one or more layers. */
    bounds(layers) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      layers.forEach(l => this.corners(l).forEach(p => {
        x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
      }));
      if (!isFinite(x0)) return null;
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
    },

    /** Point → layer id, topmost first. Respects visibility and locks. */
    hitTest(px, py, opts) {
      const includeLocked = opts && opts.includeLocked;
      const layers = Store.doc.layers;
      for (let i = layers.length - 1; i >= 0; i--) {
        const l = layers[i];
        if (!l.visible) continue;
        if (l.locked && !includeLocked) continue;
        if (this.pointIn(l, px, py)) return l.id;
      }
      return null;
    },

    pointIn(l, px, py) {
      const rad = -U.deg2rad(l.rotation || 0);
      const p = U.rotatePoint(px, py, l.x, l.y, rad);
      const s = this.size(l);
      const slack = 2;
      return Math.abs(p.x - l.x) <= s.w / 2 + slack && Math.abs(p.y - l.y) <= s.h / 2 + slack;
    },

    layersInRect(r) {
      const x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1);
      const y0 = Math.min(r.y0, r.y1), y1 = Math.max(r.y0, r.y1);
      return Store.doc.layers.filter(l => {
        if (!l.visible || l.locked) return false;
        return this.corners(l).some(p => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1);
      }).map(l => l.id);
    },

    /* ── painting ───────────────────────────────────────────────────── */
    paint() {
      if (!this.bctx) return;
      const d = Store.doc, ctx = this.bctx, k = this.zoom * this.dpr;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.board.width, this.board.height);
      ctx.setTransform(k, 0, 0, k, 0, 0);

      this.paintBackground(ctx, false);

      const q = this.zoom * this.dpr;
      d.layers.forEach(l => { if (l.visible) this.drawLayer(ctx, l, q); });
      this.paintOverlay();
    },

    /**
     * Canvas background: a colour, the transparency checker, and/or an image.
     * `flat` is for export — it leaves the checkerboard out.
     */
    paintBackground(ctx, flat) {
      const d = Store.doc, bg = d.bg;
      if (bg.mode === 'transparent') {
        if (!flat) this.checker(ctx, d.width, d.height);
      } else {
        ctx.fillStyle = bg.color || '#000';
        ctx.fillRect(0, 0, d.width, d.height);
      }
      if (bg.mode !== 'image' || !bg.image) return;

      const img = bitmap(bg.image, () => this.paint());
      if (!img) return;
      const iw = bg.imageW || img.naturalWidth, ih = bg.imageH || img.naturalHeight;
      if (!iw || !ih) return;

      ctx.save();
      ctx.globalAlpha = bg.imageOpacity == null ? 1 : bg.imageOpacity;
      ctx.beginPath();
      ctx.rect(0, 0, d.width, d.height);
      ctx.clip();

      if (bg.fit === 'stretch') {
        ctx.drawImage(img, 0, 0, d.width, d.height);
      } else if (bg.fit === 'tile') {
        const pat = ctx.createPattern(img, 'repeat');
        if (pat) { ctx.fillStyle = pat; ctx.fillRect(0, 0, d.width, d.height); }
      } else {
        const k = bg.fit === 'contain'
          ? Math.min(d.width / iw, d.height / ih)
          : Math.max(d.width / iw, d.height / ih);
        const w = iw * k, h = ih * k;
        ctx.drawImage(img, (d.width - w) / 2, (d.height - h) / 2, w, h);
      }
      ctx.restore();
    },

    checker(ctx, w, h) {
      const s = 16;
      ctx.fillStyle = '#20242b';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#272c35';
      for (let y = 0; y < h; y += s) {
        for (let x = ((y / s) % 2) * s; x < w; x += s * 2) ctx.fillRect(x, y, s, s);
      }
    },

    /** The artwork itself, centred on the origin, with no effects applied. */
    drawArt(ctx, l) {
      if (l.type === 'emoji') { EmojiRender.draw(ctx, l.char, l.size); return; }
      if (l.type === 'image') { this.drawImage(ctx, l); return; }
      this.drawText(ctx, l);
    },

    drawImage(ctx, l) {
      const b = this.localBox(l);
      const img = bitmap(l.src, () => this.paint());
      if (img) {
        ctx.drawImage(img, -b.w / 2, -b.h / 2, b.w, b.h);
        return;
      }
      ctx.save();                                   /* still decoding */
      ctx.strokeStyle = 'rgba(255,255,255,.35)';
      ctx.fillStyle = 'rgba(255,255,255,.06)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
      ctx.restore();
    },

    /** CSS filter string for a layer's colour effects, or '' for none. */
    filterOf(l) {
      if (!l.fx) return '';
      const f = Store.fxOf(l), out = [];
      if (f.hue) out.push('hue-rotate(' + f.hue + 'deg)');
      if (f.sat !== 100) out.push('saturate(' + f.sat + '%)');
      if (f.bright !== 100) out.push('brightness(' + f.bright + '%)');
      if (f.contrast !== 100) out.push('contrast(' + f.contrast + '%)');
      if (f.gray) out.push('grayscale(' + f.gray + '%)');
      if (f.invert) out.push('invert(' + f.invert + '%)');
      if (f.blur) out.push('blur(' + f.blur + 'px)');
      if (f.shadow || f.shadowX || f.shadowY) {
        out.push('drop-shadow(' + f.shadowX + 'px ' + f.shadowY + 'px ' + f.shadow + 'px ' + f.shadowColor + ')');
      }
      return out.join(' ');
    },

    /**
     * Draw one layer.
     * `q` is device pixels per doc pixel — used to size the offscreen passes
     * (tint, sticker outline) so they stay sharp when zoomed in or exported.
     */
    drawLayer(ctx, l, q) {
      const f = Store.fxOf(l);
      ctx.save();
      ctx.globalAlpha = l.opacity == null ? 1 : l.opacity;
      if (f.blend && f.blend !== 'source-over') ctx.globalCompositeOperation = f.blend;
      ctx.translate(l.x, l.y);
      ctx.rotate(U.deg2rad(l.rotation || 0));
      ctx.scale((l.sx || 1) * (l.flipX ? -1 : 1), (l.sy || 1) * (l.flipY ? -1 : 1));

      const filter = this.filterOf(l);
      const offscreen = f.tintAmount > 0 || f.outline > 0;

      if (!offscreen) {
        if (filter) ctx.filter = filter;
        this.drawArt(ctx, l);
      } else {
        /* keep the buffer sharp for layers that are also scaled up */
        this.drawComposited(ctx, l, f, filter, (q || 1) * Math.max(l.sx || 1, l.sy || 1));
      }
      ctx.restore();
    },

    /** Tint and sticker-outline need the artwork rendered to a buffer first. */
    drawComposited(ctx, l, f, filter, q) {
      const scale = Math.max(0.25, Math.min(q || 1, 8));
      const box = this.localBox(l);
      const pad = f.outline + 10;
      const w = Math.ceil(box.w + pad * 2), h = Math.ceil(box.h + pad * 2);
      const pw = Math.max(1, Math.ceil(w * scale)), ph = Math.max(1, Math.ceil(h * scale));

      /* 1 — the artwork, tinted */
      const art = scratchAt(0, pw, ph);
      const a = art.getContext('2d');
      a.setTransform(scale, 0, 0, scale, 0, 0);
      a.translate(w / 2, h / 2);
      this.drawArt(a, l);
      if (f.tintAmount > 0) {
        a.setTransform(1, 0, 0, 1, 0, 0);
        a.globalCompositeOperation = 'source-atop';
        a.fillStyle = rgba(f.tint, f.tintAmount);
        a.fillRect(0, 0, pw, ph);
        a.globalCompositeOperation = 'source-over';
      }

      /* 2 — compose the outline ring under it */
      const out = scratchAt(1, pw, ph);
      const o = out.getContext('2d');
      o.setTransform(1, 0, 0, 1, 0, 0);
      if (f.outline > 0) {
        const sil = scratchAt(2, pw, ph);
        const si = sil.getContext('2d');
        si.setTransform(1, 0, 0, 1, 0, 0);
        si.drawImage(art, 0, 0);
        si.globalCompositeOperation = 'source-in';
        si.fillStyle = f.outlineColor;
        si.fillRect(0, 0, pw, ph);
        si.globalCompositeOperation = 'source-over';
        const r = f.outline * scale;
        for (let i = 0; i < RING; i++) {
          const ang = (i / RING) * Math.PI * 2;
          o.drawImage(sil, Math.cos(ang) * r, Math.sin(ang) * r);
        }
      }
      o.drawImage(art, 0, 0);

      /* 3 — one filtered blit into the real canvas */
      if (filter) ctx.filter = filter;
      ctx.drawImage(out, -w / 2, -h / 2, w, h);
    },

    drawText(ctx, l) {
      ctx.font = this.textFont(l);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;

      const lines = this.textLines(l);
      const lh = l.size * 1.16;
      const tracking = l.tracking || 0;
      const y0 = -((lines.length - 1) * lh) / 2;
      const laid = lines.map(line => this.layoutLine(ctx, line, l.size));

      const bgFill = this.textBgFill(l.bg, l.bgColor, l.bgAlpha);
      if (bgFill) {
        const padX = TEXT_BG_PAD * l.size;
        const boxes = lines.map((line, i) => {
          if (!line.trim()) return null;
          const w = this.lineWidth(laid[i], tracking) + padX * 2;
          return { w: w, y: y0 + i * lh - lh / 2, h: lh };
        });
        ctx.fillStyle = bgFill;
        this.textBackground(ctx, boxes, lh * 0.2);
      }

      lines.forEach((line, i) => {
        const parts = laid[i];
        let x = -this.lineWidth(parts, tracking) / 2;
        const y = y0 + i * lh;
        /* `thick` fattens the glyph in its own colour: system fonts have no bold for
           most symbols, and a brow or an eye wants a heavier line than they are drawn
           with. The outline goes outside it, so it is drawn first and wider. */
        const fat = (l.thick || 0) * l.size;
        const strokePass = (width, colour) => {
          ctx.lineWidth = width;
          ctx.strokeStyle = colour;
          let sx = x;
          parts.forEach(p => {
            if (!p.emoji) ctx.strokeText(p.g, sx, y);       // pictures take no outline
            sx += p.w + tracking;
          });
        };
        if (l.stroke > 0) strokePass(l.stroke + fat, l.strokeColor || '#000');
        if (fat > 0) strokePass(fat, l.color || '#fff');
        ctx.fillStyle = l.color || '#fff';
        parts.forEach(p => {
          if (p.emoji) {
            ctx.save();
            ctx.translate(x + p.w / 2, y);
            EmojiRender.draw(ctx, p.g, l.size);
            ctx.restore();
          } else {
            ctx.fillText(p.g, x, y);
          }
          x += p.w + tracking;
        });
      });
    },

    /** The CSS colour of a text's background box, or null when it has none. */
    textBgFill(bg, colour, alpha) {
      const base = bg === 'fill' ? (colour || '#ffffff') : TEXT_BG_BASE[bg];
      if (!base) return null;
      const a = alpha == null ? (bg === 'fill' ? 1 : 0.75) : U.clamp(alpha, 0, 1);
      const n = parseInt(String(base).replace('#', '').slice(0, 6), 16) || 0;
      return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
    },

    /**
     * One shape behind every line of a centred text: a rounded box per line, joined
     * where lines touch. Lines of nearly the same width are evened out first, then each
     * step between a narrow line and a wide one gets square corners on the narrow side
     * and an inward curve on the wide one, so the shape reads as one piece of paper.
     * Every part is drawn clockwise into one path, so the overlaps fill only once and a
     * see-through colour stays even.
     */
    textBackground(ctx, boxes, r) {
      let changed = true;
      while (changed) {
        changed = false;
        for (let i = 1; i < boxes.length; i++) {
          const a = boxes[i - 1], b = boxes[i];
          if (!a || !b || a.w === b.w) continue;
          if (Math.abs(a.w - b.w) / 2 < r * 2.5) { a.w = b.w = Math.max(a.w, b.w); changed = true; }
        }
      }

      const rounded = (x, y, w, h) => {
        const k = Math.min(r, w / 2, h / 2);
        ctx.moveTo(x + k, y);
        ctx.arcTo(x + w, y, x + w, y + h, k);
        ctx.arcTo(x + w, y + h, x, y + h, k);
        ctx.arcTo(x, y + h, x, y, k);
        ctx.arcTo(x, y, x + w, y, k);
        ctx.closePath();
      };

      ctx.beginPath();
      boxes.forEach(b => { if (b) rounded(-b.w / 2, b.y, b.w, b.h); });
      for (let i = 1; i < boxes.length; i++) {
        const a = boxes[i - 1], b = boxes[i];
        if (!a || !b) continue;
        const j = b.y;
        if (a.w === b.w) {
          const L = -a.w / 2, R = a.w / 2;
          ctx.rect(L, j - r, r, r * 2);
          ctx.rect(R - r, j - r, r, r * 2);
        } else if (a.w < b.w) {
          /* the upper line is the narrow one: curves sit above the join */
          const L = -a.w / 2, R = a.w / 2;
          ctx.rect(L, j - r, r, r);
          ctx.rect(R - r, j - r, r, r);
          ctx.moveTo(L, j); ctx.lineTo(L - r, j); ctx.arc(L - r, j - r, r, Math.PI / 2, 0, true); ctx.closePath();
          ctx.moveTo(R, j - r); ctx.arc(R + r, j - r, r, Math.PI, Math.PI / 2, true); ctx.lineTo(R, j); ctx.closePath();
        } else {
          /* the lower line is the narrow one: curves sit below the join */
          const L = -b.w / 2, R = b.w / 2;
          ctx.rect(L, j, r, r);
          ctx.rect(R - r, j, r, r);
          ctx.moveTo(L - r, j); ctx.lineTo(L, j); ctx.lineTo(L, j + r); ctx.arc(L - r, j + r, r, 0, -Math.PI / 2, true); ctx.closePath();
          ctx.moveTo(R, j); ctx.lineTo(R + r, j); ctx.arc(R + r, j + r, r, -Math.PI / 2, -Math.PI, true); ctx.lineTo(R, j); ctx.closePath();
        }
      }
      ctx.fill('nonzero');
    },

    /* ── selection overlay ──────────────────────────────────────────── */
    paintOverlay() {
      const ctx = this.octx;
      if (!ctx) return;
      const dpr = this.dpr, z = this.zoom, k = z * dpr;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);   // work in CSS px

      const sel = Store.selected();

      /* alignment guides */
      if (this.guides.length) {
        ctx.save();
        ctx.strokeStyle = '#5ac8fa';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        this.guides.forEach(g => {
          ctx.beginPath();
          if (g.type === 'v') { ctx.moveTo(g.at * z, 0); ctx.lineTo(g.at * z, Store.doc.height * z); }
          else { ctx.moveTo(0, g.at * z); ctx.lineTo(Store.doc.width * z, g.at * z); }
          ctx.stroke();
        });
        ctx.restore();
      }

      if (this.marquee) {
        const m = this.marquee;
        ctx.save();
        ctx.strokeStyle = '#5ac8fa';
        ctx.fillStyle = 'rgba(90,200,250,.12)';
        ctx.lineWidth = 1;
        const x = Math.min(m.x0, m.x1) * z, y = Math.min(m.y0, m.y1) * z;
        const w = Math.abs(m.x1 - m.x0) * z, h = Math.abs(m.y1 - m.y0) * z;
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x + .5, y + .5, w, h);
        ctx.restore();
      }

      if (!sel.length) return;

      ctx.save();
      if (sel.length > 1) {
        /* outline each member faintly, then the shared box */
        ctx.strokeStyle = 'rgba(255,201,77,.45)';
        ctx.lineWidth = 1;
        sel.forEach(l => {
          const c = this.corners(l);
          ctx.beginPath();
          c.forEach((p, i) => i ? ctx.lineTo(p.x * z, p.y * z) : ctx.moveTo(p.x * z, p.y * z));
          ctx.closePath();
          ctx.stroke();
        });
        const b = this.bounds(sel);
        this.drawFrame(ctx, [
          { x: b.x, y: b.y }, { x: b.x + b.w, y: b.y },
          { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }
        ], z, true);
      } else {
        this.drawFrame(ctx, this.corners(sel[0]), z, false);
      }
      ctx.restore();
    },

    /** Doc-space corners of the selection: one layer's rotated box, or the shared bounds. */
    selectionCorners() {
      const sel = Store.selected();
      if (!sel.length) return null;
      if (sel.length === 1) return this.corners(sel[0]);
      const b = this.bounds(sel);
      return [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];
    },

    /**
     * The selection frame in screen px. For a mouse it hugs the artwork. For a finger it
     * is pushed outwards and kept above a minimum size, so the handles sit clear of the
     * item and a touch on the item itself can only mean "move".
     */
    frame(c, z) {
      const P = c.map(p => ({ x: p.x * z, y: p.y * z }));
      if (!this.touchMode) return P;
      const cx = (P[0].x + P[2].x) / 2, cy = (P[0].y + P[2].y) / 2;
      const w = Math.hypot(P[1].x - P[0].x, P[1].y - P[0].y);
      const h = Math.hypot(P[2].x - P[1].x, P[2].y - P[1].y);
      const ux = w > 1e-6 ? (P[1].x - P[0].x) / w : 1, uy = w > 1e-6 ? (P[1].y - P[0].y) / w : 0;
      const vx = h > 1e-6 ? (P[2].x - P[1].x) / h : -uy, vy = h > 1e-6 ? (P[2].y - P[1].y) / h : ux;
      const hw = Math.max(w / 2 + TOUCH_PAD, TOUCH_MIN), hh = Math.max(h / 2 + TOUCH_PAD, TOUCH_MIN);
      return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(s => ({
        x: cx + s[0] * hw * ux + s[1] * hh * vx,
        y: cy + s[0] * hw * uy + s[1] * hh * vy
      }));
    },

    /**
     * Is a screen-space point inside the selection? `loose` tests the frame as drawn,
     * otherwise the artwork's own box.
     */
    inSelection(sx, sy, loose) {
      const c = this.selectionCorners();
      if (!c) return false;
      const z = this.zoom;
      const P = loose ? this.frame(c, z) : c.map(p => ({ x: p.x * z, y: p.y * z }));
      let sign = 0;
      for (let i = 0; i < 4; i++) {
        const a = P[i], b = P[(i + 1) % 4];
        const cr = (b.x - a.x) * (sy - a.y) - (b.y - a.y) * (sx - a.x);
        if (Math.abs(cr) < 1e-9) continue;
        if (sign && Math.sign(cr) !== sign) return false;
        sign = Math.sign(cr);
      }
      return sign !== 0;
    },

    drawFrame(ctx, c, z, multi) {
      const P = this.frame(c, z);
      ctx.strokeStyle = multi ? '#5ac8fa' : '#ffc94d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      P.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.closePath();
      ctx.stroke();

      /* rotate stalk, from the top edge midpoint */
      const pts = this.handlePoints(c, z);
      ctx.beginPath();
      ctx.moveTo((P[0].x + P[1].x) / 2, (P[0].y + P[1].y) / 2);
      ctx.lineTo(pts.rot.x, pts.rot.y);
      ctx.stroke();

      const grow = this.touchMode ? 3 : 0;
      ctx.fillStyle = '#12151a';
      Object.keys(pts).forEach(key => {
        const p = pts[key];
        const r = (key === 'rot' ? HANDLE - 1 : HANDLE - 2) + grow;
        ctx.beginPath();
        if (key === 'rot') ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        else ctx.rect(p.x - r, p.y - r, r * 2, r * 2);
        ctx.fill();
        ctx.stroke();
      });
    },

    /**
     * Handle positions in *screen* (CSS px) space, keyed by role. A finger gets the four
     * corners and the rotate handle only: the side handles stretch, and under a thumb
     * they were grabbed by accident far more often than on purpose.
     */
    handlePoints(c, z) {
      const P = this.frame(c, z);
      const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      const topMid = mid(P[0], P[1]);
      const dx = P[1].x - P[0].x, dy = P[1].y - P[0].y;
      const len = Math.hypot(dx, dy) || 1;
      const gap = this.touchMode ? ROT_GAP_TOUCH : ROT_GAP;
      const pts = {
        nw: P[0], ne: P[1], se: P[2], sw: P[3],
        rot: { x: topMid.x + (dy / len) * gap, y: topMid.y - (dx / len) * gap }
      };
      if (!this.touchMode) {
        pts.n = topMid; pts.e = mid(P[1], P[2]); pts.s = mid(P[2], P[3]); pts.w = mid(P[3], P[0]);
      }
      return pts;
    },

    /** Which handle (if any) is under a screen-space point? Fingers get a bigger target. */
    handleAt(sx, sy) {
      const slack = this.touchMode ? HANDLE + 12 : HANDLE + 2;
      const c = this.selectionCorners();
      if (!c) return null;
      const pts = this.handlePoints(c, this.zoom);
      const keys = ['rot', 'nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'];
      for (const k of keys) {
        const p = pts[k];
        if (!p) continue;
        if (Math.abs(sx - p.x) <= slack && Math.abs(sy - p.y) <= slack) return k;
      }
      return null;
    },

    /* ── export ─────────────────────────────────────────────────────── */
    exportCanvas(scale, transparent) {
      const d = Store.doc;
      const c = document.createElement('canvas');
      c.width = Math.round(d.width * scale);
      c.height = Math.round(d.height * scale);
      const ctx = c.getContext('2d');
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      if (!transparent) this.paintBackground(ctx, true);
      d.layers.forEach(l => { if (l.visible) this.drawLayer(ctx, l, scale); });
      return c;
    }
  };

  R.HANDLE = HANDLE;
  global.Renderer = R;
})(window);
