/*
 * Phone and tablet layout, after the YouTube Shorts editing screen.
 *
 * The canvas runs edge to edge. Controls float over it: a title and undo/redo
 * along the top, a tool rail down the right, Edit and Next at the bottom. The
 * three desktop panels become bottom sheets opened from those controls, text
 * is typed in a full-screen entry with the phone's own keyboard, and a layer
 * dragged onto the bin is deleted. Nothing here runs on a desktop layout
 * beyond the media query that reveals the controls.
 */
(function (global) {
  'use strict';

  const MQ = '(max-width:820px),(pointer:coarse) and (max-width:900px)';

  /* colour dots offered while typing */
  const TX_COLORS = U.PALETTE;
  const TX_BGS = ['', 'light', 'dark', 'fill'];
  const TX_BG_NAMES = { '': 'none', light: 'light', dark: 'dark', fill: 'colour' };

  const Mobile = {
    active: null,

    get on() { return window.matchMedia(MQ).matches; },

    init() {
      this.ui = U.$('#phoneUi');
      this.bottom = U.$('#ytBottom');
      this.backdrop = U.$('#sheetBackdrop');
      this.left = U.$('#pickerPanel');
      this.right = U.$('.panel-right');
      this.more = U.$('#morePanel');

      this.buildMore();
      if (window.matchMedia('(pointer:coarse)').matches) {
        const foot = U.$('.panel-left .panel-foot');
        if (foot) foot.textContent = 'Tap to add \u00B7 hold to drag it into place';
      }

      this.ui.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.sheet) this.toggle(b.dataset.sheet);
        else if (b.dataset.act) this.act(b.dataset.act);
      });

      /* "Swipe up to edit": a flick up from the bottom strip opens the layers */
      this.bottom.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        const y0 = e.clientY;
        const up = ev => {
          document.removeEventListener('pointerup', up);
          document.removeEventListener('pointercancel', up);
          if (y0 - ev.clientY > 36) this.open('layers');
        };
        document.addEventListener('pointerup', up);
        document.addEventListener('pointercancel', up);
      });

      this.initText();
      this.backdrop.addEventListener('click', () => this.close());

      [this.left, this.right, this.more].forEach(p => this.swipeToClose(p));

      /* a tap on the canvas puts the canvas back in charge */
      U.$('#overlay').addEventListener('pointerdown', () => { if (this.active) this.close(); });

      window.matchMedia(MQ).addEventListener('change', () => this.close());
      Store.on('select', () => this.syncBadge());
      this.syncBadge();
    },

    /** Rail and top-row buttons that act straight away instead of opening a sheet. */
    act(name) {
      if (name === 'text') this.openText(null);
      else if (name === 'symbols') { this.open('picker'); Picker.show('sym'); }
      else if (name === 'image') U.$('#btnImage').click();
      else if (name === 'undo') Store.undo();
      else if (name === 'redo') Store.redo();
      else if (name === 'next') U.$('#btnExport').click();
    },

    /* ── sheets ─────────────────────────────────────────────────────── */
    sheetFor(name) {
      if (name === 'picker') return this.left;
      if (name === 'layers' || name === 'style') return this.right;
      return this.more;
    },

    toggle(name) { this.active === name ? this.close() : this.open(name); },

    open(name) {
      if (!this.on) {
        /* on a desktop layout the panels are always there — just focus the right thing */
        if (name === 'picker') U.$('#emojiSearch').focus();
        return;
      }
      const sheet = this.sheetFor(name);
      [this.left, this.right, this.more].forEach(p => { if (p !== sheet) p.classList.remove('open'); });

      this.right.classList.toggle('mode-layers', name === 'layers');
      this.right.classList.toggle('mode-style', name === 'style');
      if (name === 'more') {
        this.more.hidden = false;
        if (this._name) this._name.value = Store.doc.name || '';
        if (this._fillDiag) this._fillDiag();
      }

      sheet.style.transform = '';
      sheet.classList.add('open');
      this.backdrop.hidden = false;
      this.active = name;
      this.syncBar();
      this.liftCanvas(sheet);
      if (name === 'picker') setTimeout(() => this.left.querySelector('.emoji-scroll').scrollTop |= 0, 0);
    },

    close() {
      if (!this.active) return;
      [this.left, this.right, this.more].forEach(p => { p.classList.remove('open'); p.style.transform = ''; });
      this.backdrop.hidden = true;
      this.active = null;
      this.syncBar();
      this.liftCanvas(null);
    },

    /** Nudge the artboard up so it stays visible above an open sheet. */
    liftCanvas(sheet) {
      const holder = Renderer.holder;
      if (!holder) return;
      if (!sheet || !this.on) { holder.style.transform = ''; return; }

      holder.style.transform = '';
      const ov = holder.getBoundingClientRect();
      const stage = App.stage.getBoundingClientRect();
      /* the sheet may still be sliding in, so use its height, not its live rect */
      const top = window.innerHeight - sheet.offsetHeight;
      const stripTop = stage.top + 6, stripBottom = Math.min(top - 6, stage.bottom);
      if (stripBottom - stripTop < 60) return;

      /* the middle of the canvas, where a character usually is, goes to the middle of
         what is left of the screen; a tall canvas loses its top edge rather than its subject */
      const shift = (stripTop + stripBottom) / 2 - (ov.top + ov.height / 2);
      holder.style.transform = 'translateY(' + Math.round(shift) + 'px)';
    },

    syncBar() {
      U.$$('[data-sheet]', this.ui).forEach(b => b.classList.toggle('on', b.dataset.sheet === this.active));
    },

    /** Style has nothing to show until something is selected. */
    syncBadge() {
      U.$('#ytStyle').classList.toggle('dim', !Store.selection.length);
    },

    /**
     * The bin that appears while a layer is dragged. `hide()` reports whether
     * the drag ended on it.
     */
    bin() {
      const ui = this.ui, el = U.$('#ytBin');
      let hot = false;
      return {
        show: () => ui.classList.add('dragging'),
        track: (x, y) => {
          const r = el.getBoundingClientRect();
          hot = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)) < 54;
          el.classList.toggle('hot', hot);
        },
        hide: () => {
          ui.classList.remove('dragging');
          el.classList.remove('hot');
          return hot;
        }
      };
    },

    /* ── text entry ─────────────────────────────────────────────────── */
    initText() {
      this.tx = U.$('#textEntry');
      this.txInput = U.$('#txInput');
      this.txState = { color: '#ffffff', font: Inspector.FONTS[0][0], outline: true };

      const row = U.$('#txColors');
      TX_COLORS.forEach(c => row.appendChild(U.el('button', {
        class: 'tx-dot', 'data-color': c, 'aria-label': 'Colour ' + c, style: { background: c }
      })));
      /* the last dot is the system's own colour picker, for anything the row lacks */
      this.txAny = U.el('input', { type: 'color', value: '#ffa6c9', 'aria-label': 'Any colour' });
      row.appendChild(U.el('label', { class: 'tx-dot tx-any', title: 'Any colour' }, [this.txAny]));
      this.txAny.addEventListener('input', () => { this.txState.color = this.txAny.value; this.paintText(); });
      this.txAny.addEventListener('change', () => this.txInput.focus());

      /* every control hands focus back, so the keyboard never drops mid-edit */
      const keep = fn => () => { fn(); this.paintText(); this.txInput.focus(); };
      row.addEventListener('click', e => {
        const b = e.target.closest('.tx-dot');
        if (b && b.dataset.color) keep(() => { this.txState.color = b.dataset.color; })();
      });
      /* a font from outside the list (the symbol font) is kept until the first press */
      U.$('#txFont').onclick = keep(() => {
        const fonts = Inspector.FONTS;
        const at = fonts.findIndex(f => f[0] === this.txState.font);
        this.txState.font = fonts[(at + 1) % fonts.length][0];
      });
      U.$('#txOutline').onclick = keep(() => { this.txState.outline = !this.txState.outline; });
      /* none, light, dark, colour, round again; each kind starts at its own opacity, and
         a box and an outline fight, so a box drops the outline */
      U.$('#txBg').onclick = keep(() => {
        const s = this.txState;
        s.bg = TX_BGS[(TX_BGS.indexOf(s.bg || '') + 1) % TX_BGS.length];
        s.bgAlpha = null;
        if (s.bg) s.outline = false;
      });

      /* a slider of our own: a range input would take focus and drop the keyboard */
      const track = U.$('#txAlphaTrack');
      const setAlpha = x => {
        const r = track.getBoundingClientRect();
        this.txState.bgAlpha = Math.round(U.clamp((x - r.left) / r.width, 0.05, 1) * 100) / 100;
        this.paintText();
      };
      track.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
      track.addEventListener('pointerdown', e => {
        e.preventDefault();
        try { track.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
        setAlpha(e.clientX);
        const move = ev => setAlpha(ev.clientX);
        const up = () => {
          track.removeEventListener('pointermove', move);
          track.removeEventListener('pointerup', up);
          track.removeEventListener('pointercancel', up);
          this.txInput.focus();
        };
        track.addEventListener('pointermove', move);
        track.addEventListener('pointerup', up);
        track.addEventListener('pointercancel', up);
      });
      U.$('#txDone').onclick = () => this.closeText(true);
      U.$('#txCancel').onclick = () => this.closeText(false);
      this.txInput.addEventListener('input', () => { this.growText(); this.paintMirror(); });

      /* the keyboard covers the bottom of the layout viewport without resizing it,
         so the entry follows the visual viewport to keep the colours above the keys */
      if (window.visualViewport) {
        this._fitText = () => {
          if (this.tx.hidden) return;
          this.tx.style.height = window.visualViewport.height + 'px';
          this.tx.style.top = window.visualViewport.offsetTop + 'px';
        };
        window.visualViewport.addEventListener('resize', this._fitText);
        window.visualViewport.addEventListener('scroll', this._fitText);
      }
    },

    /** The ink for text on a box of this colour: white unless the box is pale. */
    inkOn(hex) {
      const n = parseInt(String(hex || '#ffffff').replace('#', ''), 16) || 0;
      const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
      return lum > 170 ? '#000000' : '#ffffff';
    },

    /** Black on light colours, white on dark ones. */
    contrast(hex) {
      const n = parseInt(String(hex || '#ffffff').replace('#', ''), 16) || 0;
      const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
      return lum < 90 ? '#ffffff' : '#000000';
    },

    /** Open the entry for a new text, or for an existing text layer. */
    openText(layer) {
      this.close();
      const fonts = Inspector.FONTS;
      this.txLayer = layer || null;
      this.txState = layer
        ? {
          /* on a colour box the one colour you pick is the box's, as in Telegram */
          color: (layer.bg === 'fill' ? layer.bgColor : layer.color) || '#ffffff',
          font: layer.font, outline: (layer.stroke || 0) > 0,
          bg: layer.bg || '', bgAlpha: layer.bgAlpha == null ? null : layer.bgAlpha
        }
        : Object.assign({ color: '#ffffff', font: fonts[0][0], outline: true, bg: '', bgAlpha: null }, this._lastText || {});
      this.txState.outlineWas = this.txState.outline;
      this.txInput.value = layer ? layer.text : '';
      this.tx.hidden = false;
      this.paintText();
      this.growText();
      if (this._fitText) this._fitText();
      this.txInput.focus();
      const n = this.txInput.value.length;
      try { this.txInput.setSelectionRange(n, n); } catch (e) { /* not focusable yet */ }
    },

    paintText() {
      const s = this.txState, font = s.font, inp = this.txInput;
      const ink = s.bg === 'fill' ? this.inkOn(s.color) : s.color;
      inp.style.color = ink;
      inp.style.caretColor = ink;
      inp.style.fontFamily = font;
      inp.style.paintOrder = 'stroke fill';
      inp.style.webkitTextStroke = s.outline ? '3px ' + this.contrast(ink) : '0';
      U.$('#txFont').style.fontFamily = font;
      U.$('#txOutline').classList.toggle('on', s.outline);
      const bgBtn = U.$('#txBg');
      bgBtn.classList.toggle('bg-light', s.bg === 'light');
      bgBtn.classList.toggle('bg-dark', s.bg === 'dark');
      bgBtn.classList.toggle('bg-fill', s.bg === 'fill');
      const ico = bgBtn.firstElementChild;
      ico.style.background = s.bg === 'fill' ? s.color : '';
      ico.style.color = s.bg === 'fill' ? ink : '';
      bgBtn.setAttribute('aria-label', 'Background: ' + TX_BG_NAMES[s.bg || '']);

      const alphaRow = U.$('#txAlpha');
      alphaRow.hidden = !s.bg;
      if (s.bg) {
        const a = s.bgAlpha == null ? (s.bg === 'fill' ? 1 : 0.75) : s.bgAlpha;
        const base = Renderer.textBgFill(s.bg, s.color, 1);
        U.$('#txAlphaTrack').style.background = 'linear-gradient(to right,' + base.replace(/,1\)$/, ',0)') + ',' + base + '),' +
          'repeating-conic-gradient(#8a8a8e 0 25%,#d8d8dc 0 50%) 0 0/14px 14px';
        U.$('.tx-alpha-thumb').style.left = (a * 100) + '%';
        U.$('.tx-alpha-thumb').style.background = base;
        U.$('#txAlphaVal').textContent = Math.round(a * 100) + '%';
      }
      this.paintMirror();
      const listed = TX_COLORS.indexOf(String(s.color).toLowerCase()) >= 0;
      U.$$('.tx-dot', this.tx).forEach(d => d.classList.toggle('on',
        d.dataset.color ? d.dataset.color === String(s.color).toLowerCase() : !listed));
    },

    /** Draw the background boxes under the typed text, line by line as it wraps. */
    paintMirror() {
      const m = U.$('#txMirror'), inp = this.txInput, s = this.txState;
      if (!m || !s) return;
      m.textContent = '';
      const fill = Renderer.textBgFill(s.bg, s.color, s.bgAlpha);
      if (!fill) return;
      const cs = getComputedStyle(inp);
      m.style.fontFamily = cs.fontFamily;
      m.style.fontSize = cs.fontSize;
      m.style.fontWeight = cs.fontWeight;
      m.style.lineHeight = cs.lineHeight;
      inp.value.split('\n').forEach((line, i) => {
        if (i) m.appendChild(document.createTextNode('\n'));
        if (line.trim()) m.appendChild(U.el('span', { text: line, style: { background: fill } }));
        else m.appendChild(document.createTextNode(line));
      });
    },

    growText() {
      const inp = this.txInput;
      inp.style.height = 'auto';
      inp.style.height = inp.scrollHeight + 'px';
    },

    setOutline(l, s) {
      l.stroke = s.outline ? Math.max(3, Math.round(l.size * 0.07)) : 0;
      l.strokeColor = this.contrast(s.color);
    },

    closeText(commit) {
      const text = this.txInput.value.replace(/\s+$/, '');
      const s = this.txState, l = this.txLayer;
      this.txInput.blur();
      this.tx.hidden = true;
      this.tx.style.height = '';
      this.tx.style.top = '';
      this.txLayer = null;
      if (!commit) return;

      /* only a brand-new text sets the style the next one starts with */
      if (!l) this._lastText = { color: s.color, font: s.font, outline: s.outline, bg: s.bg || '', bgAlpha: s.bgAlpha };
      /* a colour box takes the picked colour, and its text the ink that reads on it */
      const paint = t => {
        t.bg = s.bg || '';
        t.bgAlpha = s.bgAlpha == null ? null : s.bgAlpha;
        if (t.bg === 'fill') { t.bgColor = s.color; t.color = this.inkOn(s.color); }
        else t.color = s.color;
      };
      const font = s.font;
      const title = t => t.split('\n')[0].slice(0, 22) || 'Text';

      if (l) {
        if (!Store.find(l.id)) return;
        if (!text.trim()) { Store.remove([l.id]); return; }       // emptied: the text goes
        Store.act(() => {
          l.text = text;
          l.name = title(text);
          l.font = font;
          paint(l);
          /* an outline set by hand in Style survives an edit that did not toggle it */
          if (s.outline !== s.outlineWas) this.setOutline(l, s);
          else if (l.stroke > 0) l.strokeColor = this.contrast(l.color);
        });
        return;
      }

      if (!text.trim()) return;
      /* one emoji on its own becomes an emoji layer: the piece characters are built from */
      const parts = U.graphemes(text.trim());
      if (parts.length === 1 && U.isEmoji(parts[0])) { App.addEmoji(parts[0], null); return; }

      const p = this.visibleCentre();
      const nl = Store.newTextLayer(text, p.x, p.y);
      nl.name = title(text);
      nl.font = font;
      paint(nl);
      /* a long line starts out fitting the canvas rather than running off its edge */
      const room = Store.doc.width * 0.84, wide = Renderer.localBox(nl).w;
      if (wide > room) nl.size = Math.max(24, Math.floor(nl.size * room / wide));
      this.setOutline(nl, s);
      Store.add(nl);
    },

    /** Drag the grab handle down to dismiss. */
    swipeToClose(panel) {
      panel.addEventListener('pointerdown', e => {
        if (!this.on || !panel.classList.contains('open')) return;
        const r = panel.getBoundingClientRect();
        if (e.clientY - r.top > 26) return;          // only the handle strip
        const y0 = e.clientY;
        let dy = 0;
        const move = ev => {
          dy = Math.max(0, ev.clientY - y0);
          panel.style.transition = 'none';
          panel.style.transform = 'translateY(' + dy + 'px)';
        };
        const up = () => {
          document.removeEventListener('pointermove', move);
          document.removeEventListener('pointerup', up);
          panel.style.transition = '';
          if (dy > 70) this.close(); else panel.style.transform = '';
        };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
      });
    },

    /* ── the More sheet mirrors the desktop toolbar ─────────────────── */
    buildMore() {
      const tap = id => () => { this.close(); U.$('#' + id).click(); };
      const body = U.$('#moreBody');
      const grid = (items) => U.el('div', { class: 'more-grid' }, items.map(it =>
        U.el('button', { class: 'btn' + (it.primary ? ' primary' : ''), text: it.label, onclick: it.fn })));

      body.innerHTML = '';
      /* the top bar and its name field are hidden on phones, so the name lives here */
      this._name = U.el('input', { type: 'text', 'aria-label': 'Project name', spellcheck: 'false' });
      this._name.addEventListener('change', () => {
        const field = U.$('#docName');
        field.value = this._name.value;
        field.dispatchEvent(new Event('change'));
      });
      body.appendChild(U.el('div', { class: 'field more-name' }, [
        U.el('label', { text: 'Name' }), U.el('div', { class: 'grow' }, this._name)
      ]));
      body.appendChild(grid([
        { label: 'Add text', fn: tap('btnAddText') },
        { label: 'Image…', fn: tap('btnImage') },
        { label: 'Word art…', fn: tap('btnWordart') },
        { label: 'Canvas…', fn: tap('btnCanvas') },
        { label: 'Emoji set…', fn: tap('btnSettings') }
      ]));
      body.appendChild(grid([
        { label: 'Undo', fn: () => Store.undo() },
        { label: 'Redo', fn: () => Store.redo() },
        { label: 'Fit to screen', fn: () => { this.close(); Renderer.fit(App.stage); } },
        { label: 'Check for update', fn: () => { this.close(); App.checkForUpdate(true); } },
        { label: 'Open…', fn: tap('btnOpen') },
        { label: 'Save', fn: tap('btnSave') },
        { label: 'Export PNG', primary: true, fn: tap('btnExport') }
      ]));

      const mirror = (srcId, label) => {
        const src = U.$('#' + srcId);
        const box = U.el('input', { type: 'checkbox' });
        box.checked = src.checked;
        box.addEventListener('change', () => {
          src.checked = box.checked;
          src.dispatchEvent(new Event('change'));
        });
        return U.el('label', { class: 'chk' }, [box, document.createTextNode(' ' + label)]);
      };
      body.appendChild(U.el('div', { class: 'more-toggles' }, [
        mirror('chkSnap', 'Snap'), mirror('chkGuides', 'Guides')
      ]));
      body.appendChild(U.el('p', {
        class: 'note',
        text: 'Drag to move · pinch on a selection to scale and turn it · pinch elsewhere to zoom the canvas · '
          + 'hold an emoji in the picker to drag it into place · Image… opens your photos or the camera.'
      }));
      body.appendChild(this.diagnostics());
    },

    /** Which build this device is running, and the numbers the layout depends on. */
    diagText() {
      const probe = U.el('div', {
        style: {
          position: 'fixed', top: '0', left: '0', width: '1px', visibility: 'hidden',
          height: '100lvh', paddingTop: 'env(safe-area-inset-top,0px)',
          paddingBottom: 'env(safe-area-inset-bottom,0px)'
        }
      });
      document.body.appendChild(probe);
      const cs = getComputedStyle(probe);
      const lvh = Math.round(probe.getBoundingClientRect().height);
      const envT = Math.round(parseFloat(cs.paddingTop) || 0);
      const envB = Math.round(parseFloat(cs.paddingBottom) || 0);
      probe.remove();

      const R = n => Math.round(n);
      const rootCS = getComputedStyle(document.documentElement);
      const b = document.body.getBoundingClientRect();
      const top = U.$('.yt-top').getBoundingClientRect();
      const bar = this.bottom.getBoundingClientRect();
      const stage = App.stage.getBoundingClientRect();
      const art = Renderer.holder.getBoundingClientRect();

      return 'build  ' + App.BUILD + '\n' +
        'screen ' + screen.width + '\u00d7' + screen.height +
          '  inner ' + window.innerWidth + '\u00d7' + window.innerHeight + '  lvh ' + lvh + '\n' +
        'env    ' + envT + '/' + envB +
          '   used ' + rootCS.getPropertyValue('--sat').trim() + '/' + rootCS.getPropertyValue('--sab').trim() + '\n' +
        'body   ' + R(b.top) + '\u2192' + R(b.bottom) + '\n' +
        'top    ' + R(top.top) + '\u2192' + R(top.bottom) + '\n' +
        'stage  ' + R(stage.top) + '\u2192' + R(stage.bottom) + '\n' +
        'art    ' + R(art.top) + '\u2192' + R(art.bottom) +
          '  gap ' + R(art.top - stage.top) + '/' + R(stage.bottom - art.bottom) + '\n' +
        'bottom ' + R(bar.top) + '\u2192' + R(bar.bottom) + '\n' +
        'mode   ' + (matchMedia('(display-mode: standalone)').matches ? 'installed' : 'browser') +
          '  zoom ' + Math.round(Renderer.zoom * 100) + '%';
    },

    diagnostics() {
      const pre = U.el('pre', { class: 'diag' });
      this._fillDiag = () => { pre.textContent = this.diagText(); };
      this._fillDiag();
      return pre;
    },

    /** Tap the logo to show the same numbers over the canvas. */
    toggleDiagOverlay() {
      if (this._diagBox) { this._diagBox.remove(); this._diagBox = null; return; }
      this._diagBox = U.el('pre', {
        class: 'diag diag-float',
        onclick: () => { this._diagBox.remove(); this._diagBox = null; }
      }, this.diagText());
      document.body.appendChild(this._diagBox);
    },

    /** Centre of the canvas area the sheets are not covering. */
    visibleCentre() {
      const ov = U.$('#overlay').getBoundingClientRect();
      let floor = window.innerHeight;
      if (this.on) {
        const open = [this.left, this.right, this.more].find(p => p.classList.contains('open'));
        floor = open ? open.getBoundingClientRect().top : (this.bottom.getBoundingClientRect().top || floor);
      }
      const top = Math.max(ov.top, 0);
      const bottom = Math.min(ov.bottom, floor);
      const y = bottom > top + 40 ? (top + bottom) / 2 : (ov.top + ov.bottom) / 2;
      const p = Renderer.toDoc((ov.left + ov.right) / 2, y);
      return {
        x: U.clamp(p.x, 0, Store.doc.width),
        y: U.clamp(p.y, 0, Store.doc.height)
      };
    }
  };

  global.Mobile = Mobile;
})(window);
