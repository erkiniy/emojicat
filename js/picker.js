/*
 * Emoji picker: category tabs, fuzzy-ish search over Unicode CLDR names,
 * skin-tone modifier, recents, click-to-add and drag-to-place.
 *
 * It also holds the face-parts palette: plain text symbols (circles, curves,
 * triangles, strokes) that characters' eyes, brows and mouths are drawn with.
 * Those are added as text layers, not emoji, so they take a colour and a weight.
 */
(function (global) {
  'use strict';

  const GROUP_ICONS = ['😀', '🧑', '🐻', '🍔', '🚗', '⚽️', '💡', '🔣', '🏳️'];
  const TONES = ['', '\u{1F3FB}', '\u{1F3FC}', '\u{1F3FD}', '\u{1F3FE}', '\u{1F3FF}'];
  const RECENT_MAX = 44;

  /* Symbols are set in whatever the device has: there is no font to bundle that
     covers them all, so the palette sticks to glyphs every system carries. */
  const SYMBOL_FONT = 'system-ui, -apple-system, "Segoe UI Symbol", "Apple Symbols", ' +
    '"Noto Sans Symbols 2", "Noto Sans Symbols", "Arial Unicode MS", sans-serif';
  const TXT = '\uFE0E';     // asks for the text drawing of a character that also has an emoji one
  const SYMBOLS = [
    ['Eyes', ['\u25CB', '\u25EF', '\u25CF', '\u25C9', '\u25CE', '\u2299', '\u25D5', '\u25D4', '\u25D0', '\u25D1',
      '\u2022', '\u00B0', '\u0298', '\u00D7', '^', '\u02D8', '\u02C7', '\u2013', '\u30FC', '\uFF1E', '\uFF1C', '\u2229', '\u222A']],
    ['Brows and curves', ['\uFE35', '\uFE36', '\u2312', '\u203F', '\u25E0', '\u25E1', '\u25DC', '\u25DD', '\u25DE', '\u25DF',
      '\u256D', '\u256E', '\u2570', '\u256F', '(', ')', '\uFE3F', '\uFE40', '\u2227', '\u2228',
      '\uFF0F', '\uFF3C', '\u2571', '\u2572', '\u203E', '\uFF3F', '\u2500', '\u2501', '\uFF5E', '\u02DC']],
    ['Mouths and noses', ['\u25B7', '\u25C1', '\u25B3', '\u25BD', '\u25B5', '\u25BF', '\u03C9', '\u1D25', '\u03B5', '\u0437', '3',
      '\u0434', '\u30ED', '\u53E3', 'o', 'O', '\u2323', '\u2322', '\uFE4F', '\u3145', '\u3142', '\u3141',
      '\u2207', '\u25B1', '\u25AD', 'v', 'w', 'u', '\u2038']],
    ['Triangles and arrows', ['\u25B6' + TXT, '\u25C0' + TXT, '\u25B2', '\u25BC', '\u25B8', '\u25C2', '\u25B4', '\u25BE',
      '\u25E2', '\u25E3', '\u25E4', '\u25E5', '\u27A4', '\u2192', '\u2190', '\u2191', '\u2193']],
    ['Shapes', ['\u25A0', '\u25A1', '\u25A2', '\u25AC', '\u25AE', '\u25AF', '\u25C6', '\u25C7', '\u25D6', '\u25D7',
      '\u2605', '\u2606', '\u2665' + TXT, '\u2661', '\u2666' + TXT, '\u2662', '\u2726', '\u2727',
      '\u271A', '\u2716' + TXT, '\u273F', '\u2740', '\u266A', '\u266B']],
    ['Marks', ["'", '"', '`', '\u00B4', ',', '.', ':', ';', '!', '?', '\u2026', '\u00B7', '*', '\u203B', '\u2248', '~',
      '=', '+', '#', '/', '\\', '|', '\u30CE', '\u30FD', '\u5F61', '\u30DF', '\u3003']]
  ];
  const SYMBOL_SET = new Set();
  SYMBOLS.forEach(g => g[1].forEach(c => SYMBOL_SET.add(c)));

  /* ink for new symbols: '' picks black or white against whatever is underneath */
  const INKS = ['', '#000000', '#ffffff', '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#0a84ff', '#5e5ce6', '#ff2d92'];

  const Picker = {
    data: null,
    items: [],        // {c,name,g,s,tone}
    tone: 0,
    cat: 'recent',
    onPick: null,
    recents: [],
    ink: '',
    SYMBOL_FONT: SYMBOL_FONT,

    isSymbol(ch) { return SYMBOL_SET.has(ch); },

    init(onPick) {
      this.onPick = onPick;
      const d = global.EMOJI_DATA;
      this.data = d;
      this.items = d.emoji.map(e => ({
        c: e[0], name: e[1], g: e[2], s: e[3], tone: e.length > 4,
        key: (e[1] + ' ' + d.subgroups[e[3]]).toLowerCase()
      }));

      const prefs = Store.prefs();
      this.recents = Array.isArray(prefs.recents) ? prefs.recents : [];
      this.tone = prefs.tone || 0;
      this.ink = prefs.ink || '';

      this.elScroll = U.$('#emojiScroll');
      this.elTabs = U.$('#catTabs');
      this.elSearch = U.$('#emojiSearch');
      this.elToneBtn = U.$('#toneBtn');
      this.elTonePop = U.$('#tonePop');

      this.elSearch.placeholder = 'Search ' + this.items.length.toLocaleString() + ' emoji…';
      this.buildTabs();
      this.bind();
      this.render();
    },

    buildTabs() {
      const tab = (cat, title, icon) => U.el('button', {
        class: this.cat === cat ? 'on' : null, title: title, 'data-cat': cat
      }, cat === 'sym' ? U.el('span', { class: 'sym-tab', text: icon }) : EmojiRender.node(icon));
      const frag = document.createDocumentFragment();
      frag.appendChild(tab('recent', 'Recent', '\u{1F558}'));
      frag.appendChild(tab('sym', 'Face parts and symbols', '\u30C4'));
      this.data.groups.forEach((g, i) => frag.appendChild(tab(String(i), g, GROUP_ICONS[i] || '\u2022')));
      this.elTabs.innerHTML = '';
      this.elTabs.appendChild(frag);
    },

    bind() {
      this.elTabs.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (b) this.show(b.dataset.cat);
      });

      /* ink dots at the top of the symbol palette */
      this.elScroll.addEventListener('click', e => {
        const dot = e.target.closest('.ink-dot');
        if (!dot) return;
        this.ink = dot.dataset.ink;
        Store.setPref('ink', this.ink);
        U.$$('.ink-dot', this.elScroll).forEach(d => d.classList.toggle('on', d === dot));
      });

      this.elSearch.addEventListener('input', U.debounce(() => this.render(), 90));
      this.elSearch.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          const first = U.$('.emoji-cell', this.elScroll);
          if (first) first.click();
        }
        if (e.key === 'Escape') { this.elSearch.value = ''; this.render(); }
      });

      this.paintTones();
      this.elToneBtn.addEventListener('click', () => { this.elTonePop.hidden = !this.elTonePop.hidden; });
      this.elTonePop.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        this.tone = +b.dataset.tone;
        Store.setPref('tone', this.tone);
        this.paintTones();
        this.elTonePop.hidden = true;
        this.render();
      });
      document.addEventListener('pointerdown', e => {
        if (this.elTonePop.hidden) return;
        if (!this.elTonePop.contains(e.target) && e.target !== this.elToneBtn) this.elTonePop.hidden = true;
      });

      /* click = add at canvas centre · drag = place where you drop */
      this.elScroll.addEventListener('pointerdown', e => {
        const cell = e.target.closest('.emoji-cell');
        if (!cell) return;
        this.startDrag(cell.dataset.char, e);
      });
    },

    /** The skin-tone button and its menu, drawn in the active emoji set. */
    paintTones() {
      const hand = '\u270B';
      const put = (node, ch) => { node.textContent = ''; node.appendChild(EmojiRender.node(ch)); };
      put(this.elToneBtn, this.applyTone(hand));
      U.$$('button', this.elTonePop).forEach(b => {
        const t = +b.dataset.tone;
        put(b, t ? hand + TONES[t] : hand);
      });
    },

    applyTone(ch) {
      if (!this.tone) return ch;
      const mod = TONES[this.tone];
      const cps = Array.from(ch);
      if (cps.length > 1 && cps[1] === '️') return cps[0] + mod + cps.slice(2).join('');
      return cps[0] + mod + cps.slice(1).join('');
    },

    /** Switch to a category tab: 'recent', 'sym', or a group index as a string. */
    show(cat) {
      this.cat = cat;
      U.$$('button', this.elTabs).forEach(x => x.classList.toggle('on', x.dataset.cat === cat));
      this.elSearch.value = '';
      this.render();
      this.elScroll.scrollTop = 0;
    },

    /** CLDR name for an emoji character, if we know one. */
    nameOf(ch) {
      const strip = s => Array.from(s).filter(c => c !== '\uFE0F' && !/[\u{1F3FB}-\u{1F3FF}]/u.test(c)).join('');
      if (!this._byChar) {
        this._byChar = new Map();
        this.items.forEach(i => {
          this._byChar.set(i.c, i.name);
          const bare = strip(i.c);
          if (!this._byChar.has(bare)) this._byChar.set(bare, i.name);
        });
      }
      return this._byChar.get(ch) || this._byChar.get(strip(ch)) || ch;
    },

    display(item) { return item.tone ? this.applyTone(item.c) : item.c; },

    matches() {
      const q = this.elSearch.value.trim().toLowerCase();
      if (q) {
        const words = q.split(/\s+/);
        const hits = this.items.filter(it => words.every(w => it.key.indexOf(w) >= 0));
        hits.sort((a, b) => {
          const as = a.name.toLowerCase().startsWith(q) ? 0 : 1;
          const bs = b.name.toLowerCase().startsWith(q) ? 0 : 1;
          return as - bs || a.name.length - b.name.length;
        });
        /* a search for "eyes" or "mouth" also turns up the symbols filed under that name */
        const syms = [];
        SYMBOLS.forEach(g => {
          if (words.every(w => g[0].toLowerCase().indexOf(w) >= 0)) g[1].forEach(c => syms.push({ c: c, name: g[0], raw: true }));
        });
        const all = hits.slice(0, 500).concat(syms);
        return { mode: 'flat', list: all, label: all.length + ' result' + (all.length === 1 ? '' : 's') };
      }
      if (this.cat === 'recent') {
        const list = this.recents.map(c => {
          const found = this.items.find(i => i.c === c);
          return found || { c: c, name: c, g: -1, s: -1, tone: false, raw: true };
        });
        return { mode: 'flat', list: list, label: 'Recently used' };
      }
      const g = +this.cat;
      return { mode: 'sub', list: this.items.filter(i => i.g === g) };
    },

    render() {
      if (this.cat === 'sym' && !this.elSearch.value.trim()) { this.renderSymbols(); return; }
      const res = this.matches();
      const frag = document.createDocumentFragment();

      if (!res.list.length) {
        frag.appendChild(U.el('div', {
          class: 'empty-note',
          text: this.cat === 'recent' && !this.elSearch.value
            ? 'No recent emoji yet.\nPick a category above to start building.'
            : 'Nothing matched that search.'
        }));
      } else if (res.mode === 'flat') {
        frag.appendChild(U.el('div', { class: 'emoji-sub', text: res.label }));
        frag.appendChild(this.grid(res.list));
      } else {
        let current = null, bucket = [];
        const flush = () => {
          if (!bucket.length) return;
          frag.appendChild(U.el('div', { class: 'emoji-sub', text: this.data.subgroups[current].replace(/-/g, ' ') }));
          frag.appendChild(this.grid(bucket));
          bucket = [];
        };
        res.list.forEach(it => {
          if (it.s !== current) { flush(); current = it.s; }
          bucket.push(it);
        });
        flush();
      }

      this.elScroll.innerHTML = '';
      this.elScroll.appendChild(frag);
    },

    renderSymbols() {
      const frag = document.createDocumentFragment();
      frag.appendChild(U.el('div', { class: 'emoji-sub', text: 'Ink' }));
      frag.appendChild(U.el('div', { class: 'ink-row' }, INKS.map(c => U.el('button', {
        class: 'ink-dot' + (c ? '' : ' auto') + (this.ink === c ? ' on' : ''), 'data-ink': c, type: 'button',
        title: c ? c : 'Automatic: black on light, white on dark',
        style: c ? { background: c } : null, text: c ? null : 'A'
      }))));
      SYMBOLS.forEach(g => {
        const cells = g[1].filter(c => this.drawable(c)).map(c => ({ c: c, name: g[0], raw: true }));
        if (!cells.length) return;
        frag.appendChild(U.el('div', { class: 'emoji-sub', text: g[0] }));
        frag.appendChild(this.grid(cells));
      });
      this.elScroll.innerHTML = '';
      this.elScroll.appendChild(frag);
    },

    /**
     * Whether this device can draw a symbol at all. A glyph that comes out blank,
     * or identical to the box an unassigned code point gets, is left off the palette.
     */
    drawable(ch) {
      if (!this._probe) {
        const c = document.createElement('canvas');
        c.width = c.height = 28;
        this._probe = c.getContext('2d', { willReadFrequently: true });
        this._probe.font = '20px ' + SYMBOL_FONT;
        this._probe.textAlign = 'center';
        this._probe.textBaseline = 'middle';
        this._seen = new Map();
        this._tofu = this.inkOf('\uFFFF');
      }
      if (!this._seen.has(ch)) {
        const sig = this.inkOf(ch);
        this._seen.set(ch, sig !== '' && sig !== this._tofu);
      }
      return this._seen.get(ch);
    },

    inkOf(ch) {
      const g = this._probe;
      g.clearRect(0, 0, 28, 28);
      g.fillText(ch, 14, 14);
      const d = g.getImageData(0, 0, 28, 28).data;
      let sig = '';
      for (let i = 3; i < d.length; i += 4) if (d[i] > 40) sig += (i >> 2).toString(36) + ',';
      return sig;
    },

    grid(list) {
      const g = U.el('div', { class: 'emoji-grid' });
      list.forEach(it => {
        const ch = it.raw ? it.c : this.display(it);
        const sym = this.isSymbol(ch);
        g.appendChild(U.el('button', {
          class: 'emoji-cell' + (sym ? ' sym' : ''), 'data-char': ch, title: it.name, type: 'button'
        }, sym ? ch : EmojiRender.node(ch)));
      });
      return g;
    },

    remember(ch) {
      this.recents = [ch].concat(this.recents.filter(c => c !== ch)).slice(0, RECENT_MAX);
      Store.setPref('recents', this.recents);
      if (this.cat === 'recent' && !this.elSearch.value) this.render();
    },

    /* ── click / drag placement ─────────────────────────────────────── */
    /**
     * Mouse: drag straight away. Touch: a tap adds the emoji, a short hold
     * picks it up so you can place it, and a plain swipe still scrolls the list.
     */
    startDrag(ch, downEvt) {
      const touch = downEvt.pointerType === 'touch';
      const startX = downEvt.clientX, startY = downEvt.clientY;
      let ghost = null, moved = false, armed = !touch, holdTimer = null;

      const lift = (x, y) => {
        armed = true;
        moved = true;
        ghost = U.el('div', { class: 'drag-ghost' }, this.isSymbol(ch) ? ch : EmojiRender.node(ch));
        document.body.appendChild(ghost);
        ghost.style.left = x + 'px';
        ghost.style.top = y + 'px';
        this.elScroll.style.overflowY = 'hidden';     // stop the list scrolling under the finger
        document.body.classList.add('dragging-emoji'); // let the drop reach the canvas under a sheet
      };

      if (touch) holdTimer = setTimeout(() => { if (!moved) lift(startX, startY); }, 260);

      const move = ev => {
        const far = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (!ghost) {
          if (touch) { if (far > 10) { clearTimeout(holdTimer); armed = false; } return; }
          if (far < 5) return;
          lift(ev.clientX, ev.clientY);
        }
        ev.preventDefault();
        ghost.style.left = ev.clientX + 'px';
        ghost.style.top = ev.clientY + 'px';
      };

      const up = ev => {
        clearTimeout(holdTimer);
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        document.removeEventListener('pointercancel', up);
        this.elScroll.style.overflowY = '';
        if (ghost) ghost.remove(); else document.body.classList.remove('dragging-emoji');

        const slipped = Math.hypot(ev.clientX - startX, ev.clientY - startY) > 10;
        if (!ghost && touch && slipped) return;        // that was a scroll, not a pick

        this.remember(ch);
        if (!ghost) { this.onPick(ch, null); return; }

        const over = document.elementFromPoint(ev.clientX, ev.clientY);
        const onCanvas = over && over.closest('.canvas-holder');
        document.body.classList.remove('dragging-emoji');
        this.onPick(ch, onCanvas ? Renderer.toDoc(ev.clientX, ev.clientY) : null);
      };

      document.addEventListener('pointermove', move, { passive: false });
      document.addEventListener('pointerup', up);
      document.addEventListener('pointercancel', up);
    }
  };

  global.Picker = Picker;
})(window);
