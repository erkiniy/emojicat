/*
 * Phone and tablet layout.
 *
 * The three desktop panels become bottom sheets driven by a tab bar, and the
 * toolbar's overflow lands in a "More" sheet. Nothing here runs on a desktop
 * layout beyond the media query that reveals the bar.
 */
(function (global) {
  'use strict';

  const MQ = '(max-width:820px),(pointer:coarse) and (max-width:900px)';

  const Mobile = {
    active: null,

    get on() { return window.matchMedia(MQ).matches; },

    init() {
      this.bar = U.$('#mobileBar');
      this.backdrop = U.$('#sheetBackdrop');
      this.left = U.$('#pickerPanel');
      this.right = U.$('.panel-right');
      this.more = U.$('#morePanel');

      this.buildMore();
      if (window.matchMedia('(pointer:coarse)').matches) {
        const foot = U.$('.panel-left .panel-foot');
        if (foot) foot.textContent = 'Tap to add \u00B7 hold to drag it into place';
      }

      this.bar.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (b) this.toggle(b.dataset.sheet);
      });
      this.backdrop.addEventListener('click', () => this.close());

      [this.left, this.right, this.more].forEach(p => this.swipeToClose(p));

      /* a tap on the canvas puts the canvas back in charge */
      U.$('#overlay').addEventListener('pointerdown', () => { if (this.active) this.close(); });

      window.matchMedia(MQ).addEventListener('change', () => this.close());
      Store.on('select', () => this.syncBadge());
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

      let shift = (stripTop + stripBottom) / 2 - (ov.top + ov.height / 2);
      if (ov.height > stripBottom - stripTop) shift = stripTop - ov.top;   // tall canvas: pin the top
      holder.style.transform = 'translateY(' + Math.round(shift) + 'px)';
    },

    syncBar() {
      U.$$('button', this.bar).forEach(b => b.classList.toggle('on', b.dataset.sheet === this.active));
    },

    syncBadge() {
      const b = U.$$('button', this.bar).find(x => x.dataset.sheet === 'style');
      if (b) b.style.opacity = Store.selection.length ? '1' : '.55';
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
      const top = U.$('.topbar').getBoundingClientRect();
      const bar = this.bar.getBoundingClientRect();
      const stage = App.stage.getBoundingClientRect();
      const art = Renderer.holder.getBoundingClientRect();

      return 'build  ' + App.BUILD + '\n' +
        'screen ' + screen.width + '\u00d7' + screen.height +
          '  inner ' + window.innerWidth + '\u00d7' + window.innerHeight + '  lvh ' + lvh + '\n' +
        'env    ' + envT + '/' + envB +
          '   used ' + rootCS.getPropertyValue('--sat').trim() + '/' + rootCS.getPropertyValue('--sab').trim() + '\n' +
        'body   ' + R(b.top) + '\u2192' + R(b.bottom) + '\n' +
        'topbar ' + R(top.top) + '\u2192' + R(top.bottom) + '\n' +
        'stage  ' + R(stage.top) + '\u2192' + R(stage.bottom) + '\n' +
        'art    ' + R(art.top) + '\u2192' + R(art.bottom) +
          '  gap ' + R(art.top - stage.top) + '/' + R(stage.bottom - art.bottom) + '\n' +
        'bar    ' + R(bar.top) + '\u2192' + R(bar.bottom) + '\n' +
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
        floor = open ? open.getBoundingClientRect().top : (this.bar.getBoundingClientRect().top || floor);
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
