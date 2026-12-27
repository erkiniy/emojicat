/* Small shared helpers. No dependencies, no build step. */
(function (global) {
  'use strict';

  const U = {};

  U.$ = (sel, root) => (root || document).querySelector(sel);
  U.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  U.el = function (tag, props, children) {
    const n = document.createElement(tag);
    if (props) {
      for (const k in props) {
        const v = props[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k === 'html') n.innerHTML = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
        else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
        else if (v === true) n.setAttribute(k, '');
        else n.setAttribute(k, v);
      }
    }
    if (children) {
      (Array.isArray(children) ? children : [children]).forEach(c => {
        if (c === null || c === undefined || c === false) return;
        n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      });
    }
    return n;
  };

  U.uid = function (prefix) {
    return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  };

  U.clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  U.round = (v, p) => { const m = Math.pow(10, p || 0); return Math.round(v * m) / m; };
  U.deg2rad = d => d * Math.PI / 180;
  U.rad2deg = r => r * 180 / Math.PI;
  U.clone = o => JSON.parse(JSON.stringify(o));

  U.rotatePoint = function (x, y, cx, cy, rad) {
    const c = Math.cos(rad), s = Math.sin(rad), dx = x - cx, dy = y - cy;
    return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
  };

  /** Normalise an emoji sequence for comparison / codepoint lookups. */
  U.codepoints = function (str) {
    const out = [];
    for (const ch of str) out.push(ch.codePointAt(0).toString(16));
    return out;
  };

  /**
   * Split text into what a reader sees as single characters, so a family emoji
   * or a flag stays one unit instead of falling apart into its code points.
   */
  U.graphemes = (function () {
    if (window.Intl && Intl.Segmenter) {
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      return s => Array.from(seg.segment(String(s)), x => x.segment);
    }
    const re = /\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*|[\s\S]/gu;
    return s => String(s).match(re) || [];
  })();

  /** Emoji as a reader means it: shown as a picture by default, or asked to be. */
  U.isEmoji = function (g) {
    return /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|\u20E3|\p{Regional_Indicator}/u.test(g);
  };

  U.debounce = function (fn, ms) {
    let t;
    return function () {
      const args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(self, args), ms || 120);
    };
  };

  U.download = function (filename, blobOrUrl) {
    const url = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
    const a = U.el('a', { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (typeof blobOrUrl !== 'string') setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  let toastTimer = null;
  U.toast = function (msg, ms) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || 1900);
  };

  U.status = function (msg) {
    const s = document.getElementById('statusBar');
    if (s) s.textContent = msg;
  };

  /** localStorage that degrades to memory (Safari blocks storage on file:// in some setups). */
  U.storage = (function () {
    let ok = true;
    try {
      const k = '__emojicat_probe__';
      localStorage.setItem(k, '1');
      localStorage.removeItem(k);
    } catch (e) { ok = false; }
    const mem = {};
    return {
      persistent: ok,
      get(key) { try { return ok ? localStorage.getItem(key) : (mem[key] ?? null); } catch (e) { return mem[key] ?? null; } },
      /** Returns false when the value could only be kept in memory (blocked or full). */
      set(key, val) {
        if (!ok) { mem[key] = val; return false; }
        try { localStorage.setItem(key, val); return true; }
        catch (e) { mem[key] = val; return false; }
      },
      remove(key) { try { ok ? localStorage.removeItem(key) : delete mem[key]; } catch (e) { delete mem[key]; } }
    };
  })();

  /**
   * Read an image file into a data URL the document can carry.
   *
   * Everything is stored inline so a project stays one self-contained file, so
   * big photos are scaled down and re-encoded first: JPEG when the picture is
   * opaque, PNG when it has transparency.
   */
  U.loadImageFile = function (file, maxDim) {
    maxDim = maxDim || 2048;
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type)) { reject(new Error('not an image')); return; }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('unreadable'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('undecodable'));
        img.onload = () => {
          const w = img.naturalWidth, h = img.naturalHeight;
          if (!w || !h) { reject(new Error('empty')); return; }

          const scale = Math.min(1, maxDim / Math.max(w, h));
          if (scale === 1 && file.size < 400000) {
            resolve({ src: reader.result, w: w, h: h, name: U.baseName(file.name) });
            return;
          }

          const cw = Math.max(1, Math.round(w * scale)), chh = Math.max(1, Math.round(h * scale));
          const c = document.createElement('canvas');
          c.width = cw; c.height = chh;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, cw, chh);

          let src;
          try {
            src = U.hasAlpha(ctx, cw, chh) ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.86);
            /* re-encoding is not always a win — keep the original when it is smaller */
            if (scale === 1 && src.length > reader.result.length) src = reader.result;
          } catch (e) { src = reader.result; }
          resolve({ src: src, w: cw, h: chh, name: U.baseName(file.name) });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  };

  U.hasAlpha = function (ctx, w, h) {
    try {
      const d = ctx.getImageData(0, 0, w, h).data;
      const step = Math.max(4, Math.floor(d.length / 4 / 20000) * 4);
      for (let i = 3; i < d.length; i += step) if (d[i] < 250) return true;
      return false;
    } catch (e) { return true; }
  };

  U.baseName = function (name) {
    return String(name || 'Image').replace(/\.[^.]+$/, '').slice(0, 28) || 'Image';
  };

  /** The first image file in a drop or paste, if there is one. */
  U.imageFrom = function (dataTransfer) {
    if (!dataTransfer) return null;
    const items = dataTransfer.files && dataTransfer.files.length
      ? Array.from(dataTransfer.files)
      : Array.from(dataTransfer.items || []).map(i => i.kind === 'file' ? i.getAsFile() : null);
    return items.filter(Boolean).find(f => /^image\//.test(f.type)) || null;
  };

  U.fmtDate = function (ts) {
    const d = new Date(ts);
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };

  /*
   * The colour dots offered for text and face parts. White and black first, then the
   * light pink people reach for most, then each hue with a pale partner.
   */
  U.PALETTE = [
    '#ffffff', '#000000',
    '#ffa6c9', '#ffd1e3', '#ff2d92',
    '#ff3b30', '#ff9500', '#ffcba4',
    '#ffcc00', '#fff3a3',
    '#34c759', '#b8f2c2', '#00c7be',
    '#a8d8ff', '#0a84ff', '#5e5ce6',
    '#af52de', '#d0b8ff',
    '#a2845e', '#9a9aa0'
  ];

  global.U = U;
})(window);
