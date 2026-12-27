/*
 * Emoji picker: category tabs, fuzzy-ish search over Unicode CLDR names,
 * skin-tone modifier, recents, click-to-add and drag-to-place.
 */
(function (global) {
  'use strict';

  const GROUP_ICONS = ['😀', '🧑', '🐻', '🍔', '🚗', '⚽️', '💡', '🔣', '🏳️'];
  const TONES = ['', '\u{1F3FB}', '\u{1F3FC}', '\u{1F3FD}', '\u{1F3FE}', '\u{1F3FF}'];
  const RECENT_MAX = 44;

  const Picker = {
    data: null,
    items: [],        // {c,name,g,s,tone}
    tone: 0,
    cat: 'recent',
    onPick: null,
    recents: [],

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
      }, EmojiRender.node(icon));
      const frag = document.createDocumentFragment();
      frag.appendChild(tab('recent', 'Recent', '\u{1F558}'));
      this.data.groups.forEach((g, i) => frag.appendChild(tab(String(i), g, GROUP_ICONS[i] || '\u2022')));
      this.elTabs.innerHTML = '';
      this.elTabs.appendChild(frag);
    },

    bind() {
      this.elTabs.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        this.cat = b.dataset.cat;
        U.$$('button', this.elTabs).forEach(x => x.classList.toggle('on', x === b));
        this.elSearch.value = '';
        this.render();
        this.elScroll.scrollTop = 0;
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
        return { mode: 'flat', list: hits.slice(0, 500), label: hits.length + ' result' + (hits.length === 1 ? '' : 's') };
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

    grid(list) {
      const g = U.el('div', { class: 'emoji-grid' });
      list.forEach(it => {
        const ch = it.raw ? it.c : this.display(it);
        g.appendChild(U.el('button', {
          class: 'emoji-cell', 'data-char': ch, title: it.name, type: 'button'
        }, EmojiRender.node(ch)));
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
        ghost = U.el('div', { class: 'drag-ghost' }, EmojiRender.node(ch));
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
