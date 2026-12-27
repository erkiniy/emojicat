/*
 * Wiring: canvas interaction (select / move / scale / rotate / marquee),
 * keyboard shortcuts, toolbar, autosave.
 */
(function (global) {
  'use strict';

  const SNAP_PX = 7;        // screen px before a snap kicks in

  /* The stamp is set once, in index.html, and every asset URL carries it. */
  const BUILD = window.EMOJICAT_BUILD || 'dev';

  const App = {
    BUILD: BUILD,
    stage: null, overlay: null,
    gesture: null,
    pinch: null,
    pointers: new Map(),
    multiSelect: false,
    replaceMode: null,
    replaceImage: null,
    imageMode: null,

    init() {
      this.stage = U.$('#stage');
      this.overlay = U.$('#overlay');
      Renderer.init(U.$('#board'), this.overlay, U.$('#canvasHolder'));

      /* saved preferences for the emoji back-end */
      const prefs = Store.prefs();
      if (prefs.emojiPack) EmojiRender.setPack(prefs.emojiPack);
      EmojiRender.mode = prefs.emojiMode || EmojiRender.defaultMode();
      this.paintChrome();

      Layers.init();
      Inspector.init();
      Mobile.init();
      Picker.init((ch, pos) => (Picker.isSymbol(ch) ? this.addSymbol(ch, pos) : this.addEmoji(ch, pos)));

      Store.on('change', () => { Renderer.paint(); this.syncChrome(); });
      Store.on('paint', () => Renderer.paint());   /* paint() also redraws the overlay */
      Store.on('select', () => { Renderer.paintOverlay(); this.syncChrome(); });
      Store.on('history', () => this.syncChrome());

      this.measureSafeArea();
      this.bindCanvas();
      this.bindToolbar();
      this.bindImageIntake();
      this.bindKeys();

      if (!Store.restoreAutosave()) this.starter();
      Renderer.fit(this.stage);
      this.afterLoad();

      /* keep a fitted canvas fitted as the window changes; leave manual zoom alone */
      const onResize = U.debounce(() => {
        this.measureSafeArea();
        if (Renderer.autoFit) Renderer.fit(this.stage);
        else Renderer.paintOverlay();
      }, 120);
      window.addEventListener('resize', onResize);
      window.addEventListener('load', onResize);
      this.watchForUpdates();
      window.addEventListener('orientationchange', onResize);
      /* iOS shrinks the visual viewport for the keyboard without always firing a
         window resize, and the stage can come back a different size afterwards. */
      if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
      if (window.ResizeObserver) new ResizeObserver(onResize).observe(this.stage);
    },

    /** The few emoji in the app's own chrome, redrawn in the active set. */
    paintChrome() {
      U.$$('[data-emo]').forEach(n => {
        n.textContent = '';
        n.appendChild(EmojiRender.node(n.dataset.emo));
      });
    },

    /** A tiny example so the canvas is never blank on a first run. */
    /** Phones get a canvas the shape of the screen; everything else keeps the square. */
    shapeNewDoc() {
      if (!Mobile.on) return;
      const d = Store.doc;
      d.width = 1080;
      d.height = 1920;
      d.bg = Object.assign({}, d.bg, { mode: 'solid', color: '#000000' });
    },

    newDocument() {
      Store.reset();
      this.shapeNewDoc();
      Store.changed();
      this.afterLoad();
    },

    starter() {
      this.shapeNewDoc();
      const d = Store.doc;
      /* laid out on a 900px square, then scaled and centred on whatever the canvas is */
      const k = d.width / 900, cx = d.width / 2, cy = d.height / 2;
      const mk = (ch, dx, fy, s, rot) => {
        const l = Store.newEmojiLayer(ch, cx + dx * k, cy + (fy - 0.5) * 900 * k, s * k);
        l.rotation = rot || 0;
        l.name = Picker.nameOf(ch);
        return l;
      };
      Store.doc.layers = [
        mk('🟨', 0, 0.60, 420),
        mk('🔶', -150, 0.30, 190, -22),
        mk('🔶', 150, 0.30, 190, 22),
        mk('⬜️', 0, 0.47, 300),
        mk('👀', 0, 0.45, 150),
        mk('🌻', 0, 0.72, 120),
        mk('⭐️', -215, 0.17, 110, -15)
      ];
      Store.doc.name = 'Sunflower cat';
      U.$('#docName').value = Store.doc.name;
      Store.changed();
    },

    afterLoad() {
      U.$('#docName').value = Store.doc.name || 'Untitled';
      Renderer.resize();
      Renderer.fit(this.stage);
      Renderer.paint();
      this.syncChrome();
    },

    syncChrome() {
      U.$('#btnUndo').disabled = !Store.canUndo();
      U.$('#btnRedo').disabled = !Store.canRedo();
      U.$('#ytUndo').disabled = !Store.canUndo();
      U.$('#ytRedo').disabled = !Store.canRedo();
      U.$('#ytTitle').textContent = Store.doc.name || 'Untitled';
      const sel = Store.selected();
      const info = U.$('#selInfo');
      if (!sel.length) info.textContent = Store.doc.layers.length + ' layers · nothing selected';
      else if (sel.length === 1) {
        const l = sel[0];
        const label = l.type === 'emoji' ? l.char
          : l.type === 'image' ? '🖼 ' + String(l.name).slice(0, 14)
            : '“' + String(l.text).slice(0, 14) + '”';
        info.textContent = label +
          '  x ' + Math.round(l.x) + '  y ' + Math.round(l.y) +
          '  ' + Math.round(l.size) + 'px  ' + Math.round(l.rotation || 0) + '°';
      } else info.textContent = sel.length + ' layers selected';
    },

    /* ── adding content ─────────────────────────────────────────────── */
    addEmoji(ch, pos) {
      if (this.replaceMode) {
        const l = Store.find(this.replaceMode);
        this.replaceMode = null;
        if (l) {
          Store.act(() => { l.char = ch; l.name = Picker.nameOf(ch); });
          Picker.remember(ch);
          return;
        }
      }
      const d = Store.doc;
      const p = pos || (Mobile.on ? Mobile.visibleCentre() : { x: d.width / 2, y: d.height / 2 });
      const size = Math.round(Math.min(d.width, d.height) * 0.26);
      const l = Store.newEmojiLayer(ch, p.x, p.y, size);
      l.name = Picker.nameOf(ch);
      Store.add(l);
      Picker.remember(ch);
    },

    /* ── pictures ───────────────────────────────────────────────────── */
    /** `mode`: 'ask' (default), 'layer' or 'background'. */
    importImage(file, mode, pos) {
      if (!file) return;
      U.status('Reading ' + (file.name || 'image') + '…');
      U.loadImageFile(file, 2048).then(res => {
        U.status('Ready');
        if (mode === 'layer') this.addImageLayer(res, pos);
        else if (mode === 'background') this.setBackgroundImage(res);
        else Dialogs.image(res);
      }).catch(() => {
        U.status('Ready');
        U.toast('Could not read that image');
      });
    },

    addImageLayer(res, pos) {
      const d = Store.doc;
      const p = pos || (Mobile.on ? Mobile.visibleCentre() : { x: d.width / 2, y: d.height / 2 });
      /* start at a size that sits comfortably inside the canvas */
      const k = Math.min(d.width * 0.72 / res.w, d.height * 0.72 / res.h, 1.5);
      const l = Store.newImageLayer(res, p.x, p.y, Math.max(24, Math.round(res.w * k)));
      Store.add(l);
      U.toast('Added “' + l.name + '”');
    },

    setBackgroundImage(res) {
      Store.act(() => {
        const bg = Store.doc.bg;
        bg.mode = 'image';
        bg.image = res.src;
        bg.imageW = res.w;
        bg.imageH = res.h;
        if (!bg.fit) bg.fit = 'cover';
        if (bg.imageOpacity == null) bg.imageOpacity = 1;
      });
      U.toast('Background set');
    },

    /**
     * A face part from the symbol palette: a one-character text layer in the
     * symbol font, in the chosen ink, a little heavier than the font draws it.
     */
    addSymbol(ch, pos) {
      const d = Store.doc;
      const p = pos || (Mobile.on ? Mobile.visibleCentre() : { x: d.width / 2, y: d.height / 2 });
      const l = Store.newTextLayer(ch, p.x, p.y);
      l.name = ch;
      l.size = Math.round(Math.min(d.width, d.height) * 0.2);
      l.font = Picker.SYMBOL_FONT;
      l.weight = 400;
      l.color = Picker.ink || this.inkFor(p);
      l.stroke = 0;
      l.thick = 0.035;
      Store.add(l);
    },

    /** Black over something light, white over something dark, judged from the canvas. */
    inkFor(p) {
      try {
        const k = Renderer.zoom * Renderer.dpr;
        const px = Renderer.bctx.getImageData(Math.round(p.x * k), Math.round(p.y * k), 1, 1).data;
        const lum = px[3] < 30 ? 0 : 0.299 * px[0] + 0.587 * px[1] + 0.114 * px[2];
        return lum > 110 ? '#000000' : '#ffffff';
      } catch (e) {
        return '#000000';          // a tainted canvas cannot be read back
      }
    },

    addText() {
      const d = Store.doc;
      const l = Store.newTextLayer('Type me', d.width / 2, d.height / 2);
      Store.add(l);
      setTimeout(() => { const t = U.$('#inspector textarea'); if (t) { t.focus(); t.select(); } }, 40);
    },

    /**
     * Work out how much of the home-indicator inset is actually usable.
     *
     * An iOS Home Screen install hands the page a layout viewport one top-inset
     * shorter than the screen (812pt on an 874pt iPhone) but still anchored at
     * y=0, and it clips painting to that box. The strip underneath is already
     * clearance, so padding the tab bar by the full inset as well leaves a dead
     * band. Subtract the part of the screen the viewport cannot reach; a browser
     * tab reports a zero inset anyway, and an Android install has nothing hidden,
     * so both keep the plain value.
     */
    measureSafeArea() {
      const probe = U.el('div', {
        style: {
          position: 'fixed', top: '0', left: '0', width: '1px', visibility: 'hidden',
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)', height: '100lvh'
        }
      });
      document.body.appendChild(probe);
      const cs = getComputedStyle(probe);
      const inset = parseFloat(cs.paddingBottom) || 0;
      const insetTop = parseFloat(cs.paddingTop) || 0;
      const large = probe.getBoundingClientRect().height;
      probe.remove();

      const viewport = window.innerHeight || large;
      const hidden = Math.max(0, Math.round(large - viewport));
      const usable = Math.max(0, Math.round(inset - hidden));
      document.documentElement.style.setProperty('--sab', usable + 'px');

      /* Some Home Screen installs report no top inset even though the status bar
         is drawn over the page, which puts the clock on top of the title. Hold a
         floor that clears it on any iPhone, and cap it so an odd value cannot
         grow the header without limit. */
      const installed = matchMedia('(display-mode: standalone)').matches ||
        matchMedia('(display-mode: fullscreen)').matches ||
        window.navigator.standalone === true;
      const top = Math.min(80, installed ? Math.max(insetTop, 50) : insetTop);
      document.documentElement.style.setProperty('--sat', Math.round(top) + 'px');
      return usable;
    },

    /* ── canvas interaction ─────────────────────────────────────────── */
    screenPt(e) {
      const r = this.overlay.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    },

    bindCanvas() {
      const ov = this.overlay;

      ov.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        /* the frame is drawn differently for a finger and a mouse; follow whichever is in use */
        const touch = e.pointerType === 'touch';
        if (touch !== Renderer.touchMode && (touch || e.pointerType === 'mouse')) {
          Renderer.touchMode = touch;
          Renderer.paintOverlay();
        }

        /* a first finger means no other is down: anything still on the books is a touch the system took away */
        if (e.isPrimary && (this.pointers.size || this.pinch || this.gesture)) this.dropPointers();

        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.pointers.size === 2) {
          /* a second finger joining one that already holds the selection pinches it, wherever it lands */
          const held = !!(this.gesture && this.gesture.holds);
          this.endGesture(true);
          this.startPinch(held);
          return;
        }
        if (this.pointers.size > 2) return;

        try { ov.setPointerCapture(e.pointerId); } catch (err) { /* synthetic or stale pointer */ }
        const sp = this.screenPt(e);
        const dp = Renderer.toDoc(e.clientX, e.clientY);
        /* with a finger the artwork itself always moves: a handle only takes a touch that lands outside it */
        const onArt = Renderer.touchMode && Renderer.inSelection(sp.x, sp.y, false);
        const handle = onArt ? null : Renderer.handleAt(sp.x, sp.y);

        if (handle && Store.selection.length) {
          this.startTransform(handle, dp, e);
          return;
        }

        const hit = Renderer.hitTest(dp.x, dp.y);
        if (hit) {
          const wasSelected = Store.selection.length === 1 && Store.selection[0] === hit;
          const additive = e.shiftKey || e.metaKey || e.ctrlKey || this.multiSelect;
          if (additive) { Store.select(hit, true); }
          else if (Store.selection.indexOf(hit) < 0) {
            const l = Store.find(hit);
            /* clicking a grouped layer selects the whole group unless ⌥ is held */
            if (l.groupId && !e.altKey) Store.select(Store.groupMembers(l.groupId).map(m => m.id), false);
            else Store.select(hit, false);
          }
          if (e.altKey && !e.shiftKey) {
            const copies = Store.duplicate(Store.selection);
            if (copies.length) {
              /* the duplicate is offset; pull it back under the cursor */
              Store.selected().forEach(l => { l.x -= 24; l.y -= 24; });
            }
          }
          this.startMove(dp, e, wasSelected ? Store.find(hit) : null);
        } else if (Renderer.touchMode && Store.editable().length && Renderer.inSelection(sp.x, sp.y, true)) {
          /* the gap between a small item and its frame still belongs to the item */
          this.startMove(dp, e, null);
        } else {
          if (!e.shiftKey && !this.multiSelect) Store.clearSelection();
          if (e.pointerType === 'touch') this.startPan(e);
          else this.startMarquee(dp, e);
        }
      });

      ov.addEventListener('pointermove', e => {
        if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.pinch) { this.pinch.move(); return; }
        if (this.gesture) { this.gesture.move(e); return; }
        const sp = this.screenPt(e);
        const h = Renderer.handleAt(sp.x, sp.y);
        if (h) {
          ov.style.cursor = h === 'rot' ? 'grab'
            : (h === 'n' || h === 's') ? 'ns-resize'
              : (h === 'e' || h === 'w') ? 'ew-resize'
                : (h === 'nw' || h === 'se') ? 'nwse-resize' : 'nesw-resize';
        } else {
          const dp = Renderer.toDoc(e.clientX, e.clientY);
          ov.style.cursor = Renderer.hitTest(dp.x, dp.y) ? 'move' : 'default';
        }
      });

      const end = e => {
        this.pointers.delete(e.pointerId);
        if (this.pinch && this.pointers.size < 2) {
          this.pinch.end();
          this.pinch = null;
          return;
        }
        this.endGesture();
      };
      ov.addEventListener('pointerup', end);
      ov.addEventListener('pointercancel', end);
      /* the release can arrive elsewhere when the system takes the touch (a long press, a callout) */
      window.addEventListener('pointerup', e => { if (this.pointers.has(e.pointerId)) end(e); });
      window.addEventListener('pointercancel', e => { if (this.pointers.has(e.pointerId)) end(e); });
      window.addEventListener('blur', () => this.dropPointers());

      /* a phone can freeze or drop a backgrounded app without warning, and the autosave
         delay may never run out: finish any gesture and save on the way out */
      const leave = () => { this.dropPointers(); Store.flushPending(); };
      document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
      window.addEventListener('pagehide', leave);

      /* no long-press menu, magnifier or selection on the canvas */
      ov.addEventListener('contextmenu', e => e.preventDefault());
      ov.addEventListener('touchstart', e => e.preventDefault(), { passive: false });

      ov.addEventListener('dblclick', e => {
        const dp = Renderer.toDoc(e.clientX, e.clientY);
        const hit = Renderer.hitTest(dp.x, dp.y);
        if (!hit) return;
        const l = Store.find(hit);
        Store.select(hit, false);
        if (l.type === 'text') setTimeout(() => { const t = U.$('#inspector textarea'); if (t) t.focus(); }, 30);
      });

      /* a tap on the empty stage around the artboard lets go of the selection */
      this.stage.addEventListener('pointerdown', e => {
        if (e.target === this.stage && !this.multiSelect) Store.clearSelection();
      });

      this.stage.addEventListener('wheel', e => {
        if (!(e.metaKey || e.ctrlKey)) return;
        e.preventDefault();
        Renderer.setZoom(Renderer.zoom * (e.deltaY < 0 ? 1.1 : 0.9));
      }, { passive: false });
    },

    /** Forget every finger and finish whatever they were doing, so a lost touch cannot jam the canvas. */
    dropPointers() {
      this.pointers.clear();
      if (this.pinch) { this.pinch.end(); this.pinch = null; }
      this.endGesture(true);
    },

    /** `interrupted` is true when a second finger takes over: the gesture is cut short, not released. */
    endGesture(interrupted) {
      if (this.gesture) { this.gesture.end(interrupted); this.gesture = null; }
      Renderer.guides = [];
      Renderer.marquee = null;
      Renderer.paintOverlay();
    },

    /* one finger on empty canvas scrolls the view ------------------- */
    startPan(e) {
      const st = this.stage;
      const x0 = e.clientX, y0 = e.clientY;
      const l0 = st.scrollLeft, t0 = st.scrollTop;
      this.gesture = {
        move: ev => {
          st.scrollLeft = l0 - (ev.clientX - x0);
          st.scrollTop = t0 - (ev.clientY - y0);
        },
        end: () => { }
      };
    },

    /* two fingers ---------------------------------------------------- */
    twoPoints() {
      const it = this.pointers.values();
      return [it.next().value, it.next().value];
    },

    /**
     * Pinching on top of the selection scales and turns it; pinching anywhere
     * else zooms the canvas around the point between your fingers. `held` means
     * the first finger was already dragging the selection, which settles it.
     */
    startPinch(held) {
      const [p1, p2] = this.twoPoints();
      if (!p1 || !p2) return;
      const c0 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const d0 = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const a0 = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      const docC0 = Renderer.toDoc(c0.x, c0.y);
      const norm = d => ((d + 180) % 360 + 360) % 360 - 180;

      const read = () => {
        const [q1, q2] = this.twoPoints();
        if (!q1 || !q2) return null;
        return {
          c: { x: (q1.x + q2.x) / 2, y: (q1.y + q2.y) / 2 },
          d: Math.max(1, Math.hypot(q2.x - q1.x, q2.y - q1.y)),
          a: Math.atan2(q2.y - q1.y, q2.x - q1.x)
        };
      };

      const sel = Store.editable();
      const b = sel.length ? Renderer.bounds(sel) : null;
      const pad = 44 / Renderer.zoom;
      const onSelection = b && (held ||
        docC0.x > b.x - pad && docC0.x < b.x + b.w + pad &&
        docC0.y > b.y - pad && docC0.y < b.y + b.h + pad);

      if (onSelection) {
        const snap = sel.map(l => ({ l: l, x: l.x, y: l.y, size: l.size, rotation: l.rotation || 0 }));
        Store.beginAct();
        this.pinch = {
          move: () => {
            const n = read();
            if (!n) return;
            const k = U.clamp(n.d / d0, 0.05, 20);
            let delta = norm(U.rad2deg(n.a - a0));
            /* ignore an accidental tilt, then turn smoothly from where the dead zone ends */
            delta = Math.abs(delta) < 4 ? 0 : delta - 4 * Math.sign(delta);
            const docC1 = Renderer.toDoc(n.c.x, n.c.y);
            const dx = docC1.x - docC0.x, dy = docC1.y - docC0.y;
            snap.forEach(s => {
              const r = U.rotatePoint(s.x, s.y, docC0.x, docC0.y, U.deg2rad(delta));
              s.l.x = docC0.x + (r.x - docC0.x) * k + dx;
              s.l.y = docC0.y + (r.y - docC0.y) * k + dy;
              s.l.size = Math.max(4, s.size * k);
              s.l.rotation = s.rotation + delta;
            });
            Store.touched();
            this.syncChrome();
          },
          end: () => Store.endAct()
        };
      } else {
        const z0 = Renderer.zoom;
        this.pinch = {
          move: () => {
            const n = read();
            if (!n) return;
            Renderer.setZoom(U.clamp(z0 * (n.d / d0), 0.05, 6), false, true);
            const h = Renderer.holder.getBoundingClientRect();
            this.stage.scrollLeft += (h.left + docC0.x * Renderer.zoom) - n.c.x;
            this.stage.scrollTop += (h.top + docC0.y * Renderer.zoom) - n.c.y;
          },
          end: () => { }
        };
      }
    },

    /* move -------------------------------------------------------- */
    /**
     * Drag the selection. `tapped` is the layer under the finger when it was
     * already the selection: a tap on it without moving opens it for editing.
     */
    startMove(dp, e, tapped) {
      const layers = Store.editable();
      if (!layers.length) return;
      const start = layers.map(l => ({ l: l, x: l.x, y: l.y }));
      const snapOn = () => U.$('#chkSnap').checked;
      const x0 = e.clientX, y0 = e.clientY;
      const bin = Mobile.on ? Mobile.bin() : null;
      let moved = false;

      this.gesture = {
        holds: true,
        move: ev => {
          if (!moved) {
            /* a tap that wobbles a pixel or two is still a tap, and leaves no undo step */
            if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
            moved = true;
            Store.beginAct();
            if (bin) bin.show();
          }
          if (bin) bin.track(ev.clientX, ev.clientY);

          const p = Renderer.toDoc(ev.clientX, ev.clientY);
          let dx = p.x - dp.x, dy = p.y - dp.y;
          if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }

          start.forEach(s => { s.l.x = s.x + dx; s.l.y = s.y + dy; });

          Renderer.guides = [];
          if (snapOn() && !ev.metaKey) {
            const adj = this.snapOffset(layers);
            if (adj.dx || adj.dy) layers.forEach(l => { l.x += adj.dx; l.y += adj.dy; });
            Renderer.guides = U.$('#chkGuides').checked ? adj.guides : [];
          }
          Store.touched();
          this.syncChrome();
        },
        end: interrupted => {
          const binned = bin && bin.hide() && !interrupted;
          if (!moved) {
            if (!interrupted && tapped && tapped.type === 'text' && Mobile.on) Mobile.openText(tapped);
            return;
          }
          if (binned) {
            /* put everything back first, so undoing the delete restores it where it was */
            start.forEach(s => { s.l.x = s.x; s.l.y = s.y; });
            Store.cancelAct();
            Store.remove(layers.map(l => l.id));
            U.toast('Deleted');
            return;
          }
          Store.endAct();
        }
      };
    },

    /** Snap the selection bbox to canvas edges/centre and other layers' centres. */
    snapOffset(layers) {
      const b = Renderer.bounds(layers);
      if (!b) return { dx: 0, dy: 0, guides: [] };
      const d = Store.doc;
      const tol = SNAP_PX / Renderer.zoom;
      const moving = new Set(layers.map(l => l.id));

      const vTargets = [0, d.width / 2, d.width];
      const hTargets = [0, d.height / 2, d.height];
      Store.doc.layers.forEach(l => {
        if (moving.has(l.id) || !l.visible) return;
        vTargets.push(l.x);
        hTargets.push(l.y);
      });

      let dx = 0, dy = 0;
      const guides = [];
      let best = tol + 1;
      [b.x, b.cx, b.x + b.w].forEach(src => {
        vTargets.forEach(t => {
          const diff = t - src;
          if (Math.abs(diff) < Math.abs(best) && Math.abs(diff) <= tol) { best = diff; dx = diff; guides.length = 0; guides.push({ type: 'v', at: t }); }
        });
      });
      best = tol + 1;
      const hGuides = [];
      [b.y, b.cy, b.y + b.h].forEach(src => {
        hTargets.forEach(t => {
          const diff = t - src;
          if (Math.abs(diff) < Math.abs(best) && Math.abs(diff) <= tol) { best = diff; dy = diff; hGuides.length = 0; hGuides.push({ type: 'h', at: t }); }
        });
      });
      return { dx: dx, dy: dy, guides: guides.concat(hGuides) };
    },

    /* scale + rotate ----------------------------------------------- */
    startTransform(handle, dp, e) {
      const layers = Store.editable();
      if (!layers.length) return;
      const multi = layers.length > 1;
      const b = Renderer.bounds(layers);
      const rot0 = multi ? 0 : U.deg2rad(layers[0].rotation || 0);
      const centre = multi ? { x: b.cx, y: b.cy } : { x: layers[0].x, y: layers[0].y };

      /* anchor = the corner/edge opposite the one being dragged */
      const corners = multi
        ? [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }]
        : Renderer.corners(layers[0]);
      const mid = (a, c) => ({ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 });
      const anchors = {
        nw: corners[2], ne: corners[3], se: corners[0], sw: corners[1],
        n: mid(corners[2], corners[3]), s: mid(corners[0], corners[1]),
        w: mid(corners[1], corners[2]), e: mid(corners[3], corners[0])
      };
      const anchor = anchors[handle] || centre;

      const snapshot = layers.map(l => ({
        l: l, x: l.x, y: l.y, size: l.size, sx: l.sx || 1, sy: l.sy || 1, rotation: l.rotation || 0
      }));

      Store.beginAct();

      if (handle === 'rot') {
        const a0 = Math.atan2(dp.y - centre.y, dp.x - centre.x);
        this.gesture = {
          holds: true,
          move: ev => {
            const p = Renderer.toDoc(ev.clientX, ev.clientY);
            let delta = U.rad2deg(Math.atan2(p.y - centre.y, p.x - centre.x) - a0);
            if (ev.shiftKey) delta = Math.round(delta / 15) * 15;
            snapshot.forEach(s => {
              s.l.rotation = s.rotation + delta;
              if (multi) {
                const q = U.rotatePoint(s.x, s.y, centre.x, centre.y, U.deg2rad(delta));
                s.l.x = q.x; s.l.y = q.y;
              }
            });
            Store.touched();
            this.syncChrome();
          },
          end: () => Store.endAct()
        };
        return;
      }

      /* scale: work in the layer's own rotated frame, anchored on the opposite corner */
      const toLocal = p => U.rotatePoint(p.x, p.y, anchor.x, anchor.y, -rot0);
      const fromLocal = p => U.rotatePoint(p.x, p.y, anchor.x, anchor.y, rot0);
      const v0 = toLocal(dp);
      const d0 = { x: v0.x - anchor.x, y: v0.y - anchor.y };
      const corner = handle.length === 2;
      const localCentres = snapshot.map(s => toLocal({ x: s.x, y: s.y }));

      this.gesture = {
        holds: true,
        move: ev => {
          const v = toLocal(Renderer.toDoc(ev.clientX, ev.clientY));
          const kx = Math.abs(d0.x) > 1e-3 ? U.clamp((v.x - anchor.x) / d0.x, 0.02, 40) : 1;
          const ky = Math.abs(d0.y) > 1e-3 ? U.clamp((v.y - anchor.y) / d0.y, 0.02, 40) : 1;

          /* fx/fy move the geometry; fsize/fsx/fsy resize the artwork */
          let fx, fy, fsize = 1, fsx = 1, fsy = 1;
          const stretch = corner && ev.shiftKey && !multi;

          if (multi) {
            const f = corner ? (kx + ky) / 2 : (handle === 'e' || handle === 'w' ? kx : ky);
            fx = fy = f; fsize = f;
          } else if (stretch) {
            fx = kx; fy = ky; fsx = kx; fsy = ky;
          } else if (corner) {
            const f = (kx + ky) / 2;
            fx = fy = f; fsize = f;
          } else if (handle === 'e' || handle === 'w') {
            fx = kx; fy = 1; fsx = kx;
          } else {
            fx = 1; fy = ky; fsy = ky;
          }

          snapshot.forEach((s, i) => {
            s.l.size = Math.max(4, s.size * fsize);
            s.l.sx = Math.max(0.02, s.sx * fsx);
            s.l.sy = Math.max(0.02, s.sy * fsy);
            const c = localCentres[i];
            const moved = fromLocal({
              x: anchor.x + (c.x - anchor.x) * fx,
              y: anchor.y + (c.y - anchor.y) * fy
            });
            s.l.x = moved.x;
            s.l.y = moved.y;
          });
          Store.touched();
          this.syncChrome();
        },
        end: () => Store.endAct()
      };
    },

    /* marquee ------------------------------------------------------ */
    startMarquee(dp, e) {
      const base = e.shiftKey ? Store.selection.slice() : [];
      this.gesture = {
        move: ev => {
          const p = Renderer.toDoc(ev.clientX, ev.clientY);
          Renderer.marquee = { x0: dp.x, y0: dp.y, x1: p.x, y1: p.y };
          Renderer.paintOverlay();
        },
        end: ev => {
          if (!Renderer.marquee) return;
          const ids = Renderer.layersInRect(Renderer.marquee);
          Renderer.marquee = null;
          const merged = base.slice();
          ids.forEach(id => { if (merged.indexOf(id) < 0) merged.push(id); });
          Store.selection = merged;
          Store.selectionChanged();
          Store.touched();
        }
      };
    },

    /* ── toolbar ────────────────────────────────────────────────────── */
    bindToolbar() {
      /* The logo is a quiet place to put the layout readout — one tap, no digging. */
      U.$('.brand').addEventListener('click', () => Mobile.toggleDiagOverlay());
      U.$('#btnUndo').onclick = () => Store.undo();
      U.$('#btnRedo').onclick = () => Store.redo();
      U.$('#btnAddText').onclick = () => this.addText();
      U.$('#btnImage').onclick = () => U.$('#imgInput').click();
      U.$('#imgInput').addEventListener('change', e => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (this.replaceImage) {
          const id = this.replaceImage;
          this.replaceImage = null;
          if (f) U.loadImageFile(f, 2048).then(res => {
            const l = Store.find(id);
            if (!l) return;
            Store.act(() => { l.src = res.src; l.iw = res.w; l.ih = res.h; l.name = res.name; });
            Inspector.build();
          }).catch(() => U.toast('Could not read that image'));
          return;
        }
        this.importImage(f, this.imageMode || 'ask', null);
        this.imageMode = null;
      });
      U.$('#btnWordart').onclick = () => Dialogs.wordart();
      U.$('#btnCanvas').onclick = () => Dialogs.canvas();
      U.$('#btnSettings').onclick = () => Dialogs.emojiSet();
      U.$('#btnOpen').onclick = () => Dialogs.open();
      U.$('#btnExport').onclick = () => Dialogs.export();
      U.$('#btnSave').onclick = () => this.save();

      U.$('#btnMulti').onclick = e => {
        this.multiSelect = !this.multiSelect;
        e.currentTarget.classList.toggle('on', this.multiSelect);
        U.toast(this.multiSelect ? 'Tap layers to add them to the selection' : 'Single select');
      };
      U.$('#btnDup').onclick = () => Store.selection.length && Store.duplicate(Store.selection);
      U.$('#btnDel').onclick = () => Store.selection.length && Store.remove(Store.selection);
      U.$('#btnUp').onclick = () => Store.selection.length && Store.nudgeOrder(Store.selection, 1);
      U.$('#btnDown').onclick = () => Store.selection.length && Store.nudgeOrder(Store.selection, -1);

      U.$('#btnZoomIn').onclick = () => Renderer.setZoom(Renderer.zoom * 1.2);
      U.$('#btnZoomOut').onclick = () => Renderer.setZoom(Renderer.zoom / 1.2);
      U.$('#btnZoomFit').onclick = () => Renderer.fit(this.stage);
      U.$('#chkGuides').onchange = e => { if (!e.target.checked) Renderer.guides = []; Renderer.paintOverlay(); };

      U.$('#docName').addEventListener('change', e => {
        Store.doc.name = e.target.value.trim() || 'Untitled';
        Store.changed();
      });

      U.$('#fileInput').addEventListener('change', e => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        const r = new FileReader();
        r.onload = () => {
          try {
            const doc = JSON.parse(r.result);
            if (!doc || !Array.isArray(doc.layers)) throw new Error('not an Emojicat file');
            Store.load(doc, null);
            Dialogs.Modal.close();
            this.afterLoad();
            U.toast('Imported “' + (doc.name || 'Untitled') + '”');
          } catch (err) { U.toast('Could not read that file'); }
        };
        r.readAsText(f);
        e.target.value = '';
      });
    },

    save() {
      Store.doc.name = U.$('#docName').value.trim() || 'Untitled';
      const ok = Store.saveProject();
      U.toast(ok ? 'Saved “' + Store.doc.name + '”' : 'Storage unavailable — use Open ▸ Export file');
    },

    /* ── updates ────────────────────────────────────────────────────── */
    /**
     * A Home Screen install is resumed from memory far more often than it is
     * loaded, and the host lets browsers reuse every file for ten minutes, so a
     * phone can sit on an old build indefinitely. Ask the server which build it
     * has, on launch and whenever the app comes back to the front.
     *
     * This is the one network request the app makes, and only when it is served:
     * from file:// there is nothing to update from, and fetch is blocked anyway.
     */
    watchForUpdates() {
      if (!/^https?:$/.test(location.protocol) || !window.fetch) return;
      const touch = () => { this._touched = true; };
      document.addEventListener('pointerdown', touch, { capture: true, once: true });
      document.addEventListener('keydown', touch, { capture: true, once: true });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this.checkForUpdate(false);
      });
      this.checkForUpdate(false);
    },

    /** `manual` is the menu button: it answers even when there is nothing new. */
    checkForUpdate(manual) {
      if (!/^https?:$/.test(location.protocol) || !window.fetch) {
        if (manual) U.toast('Updates only apply to the hosted copy');
        return;
      }
      const now = Date.now();
      if (!manual && now - (this._lastCheck || 0) < 60000) return;
      this._lastCheck = now;
      fetch('index.html?cb=' + now, { cache: 'no-store' })
        .then(r => (r.ok ? r.text() : ''))
        .then(html => {
          const m = /EMOJICAT_BUILD\s*=\s*'([^']+)'/.exec(html);
          if (!m) { if (manual) U.toast('Could not check for updates'); return; }
          if (m[1] === BUILD) { if (manual) U.toast('Up to date \u00B7 build ' + BUILD); return; }
          this.offerUpdate(m[1], manual);
        })
        .catch(() => { if (manual) U.toast('Could not reach the server'); });
    },

    offerUpdate(build, manual) {
      let already = null;
      try { already = sessionStorage.getItem('emojicat.updatedTo'); } catch (e) { /* private mode */ }
      /* nothing on the canvas has been touched yet, or the user asked: just take it.
         Never twice for the same build, so a server that lags cannot cause a loop. */
      if ((manual || !this._touched) && already !== build) { this.applyUpdate(build); return; }

      if (this._updateBar) this._updateBar.remove();
      this._updateBar = U.el('div', { class: 'update-bar' }, [
        U.el('span', { text: 'A new version is ready' }),
        U.el('button', { class: 'btn sm primary', text: 'Reload', onclick: () => this.applyUpdate(build) }),
        U.el('button', { class: 'btn sm ghost', text: '\u2715', 'aria-label': 'Later', onclick: () => this._updateBar.remove() })
      ]);
      document.body.appendChild(this._updateBar);
    },

    /** Reload at an address no cache has seen; the open document is saved first. */
    applyUpdate(build) {
      Store.flush();
      try { sessionStorage.setItem('emojicat.updatedTo', build); } catch (e) { /* private mode */ }
      location.replace(location.pathname + '?v=' + encodeURIComponent(build));
    },

    /* ── pictures dropped or pasted ─────────────────────────────────── */
    bindImageIntake() {
      const stage = this.stage;

      ['dragenter', 'dragover'].forEach(t => stage.addEventListener(t, e => {
        if (!e.dataTransfer || Array.from(e.dataTransfer.types || []).indexOf('Files') < 0) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        document.body.classList.add('dropping');
      }));
      ['dragleave', 'dragend'].forEach(t => stage.addEventListener(t, e => {
        if (e.target === stage) document.body.classList.remove('dropping');
      }));
      stage.addEventListener('drop', e => {
        const file = U.imageFrom(e.dataTransfer);
        document.body.classList.remove('dropping');
        if (!file) return;
        e.preventDefault();
        const over = document.elementFromPoint(e.clientX, e.clientY);
        const pos = over && over.closest('.canvas-holder') ? Renderer.toDoc(e.clientX, e.clientY) : null;
        this.importImage(file, 'layer', pos);
      });

      document.addEventListener('paste', e => {
        const t = e.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        const file = U.imageFrom(e.clipboardData);
        if (!file) return;
        e.preventDefault();
        this.importImage(file, 'layer', null);
      });
    },

    /* ── keyboard ───────────────────────────────────────────────────── */
    bindKeys() {
      document.addEventListener('keydown', e => {
        const t = e.target;
        const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
        const mod = e.metaKey || e.ctrlKey;

        if (mod && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          e.shiftKey ? Store.redo() : Store.undo();
          return;
        }
        if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); this.save(); return; }
        if (mod && e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); Dialogs.export(); return; }
        if (mod && e.key === '0') { e.preventDefault(); Renderer.fit(this.stage); return; }
        if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); Renderer.setZoom(Renderer.zoom * 1.2); return; }
        if (mod && e.key === '-') { e.preventDefault(); Renderer.setZoom(Renderer.zoom / 1.2); return; }

        if (typing) return;

        if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); Store.selection.length && Store.duplicate(Store.selection); return; }
        if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); Store.selectAll(); return; }

        switch (e.key) {
          case 'Backspace': case 'Delete':
            if (Store.selection.length) { e.preventDefault(); Store.remove(Store.selection); }
            break;
          case 'Escape':
            if (!U.$('#modalRoot').hidden) Dialogs.Modal.close();
            else Store.clearSelection();
            break;
          case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': {
            const layers = Store.editable();
            if (!layers.length) return;
            e.preventDefault();
            const step = e.shiftKey ? 10 : 1;
            const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
            const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
            Store.act(() => layers.forEach(l => { l.x += dx; l.y += dy; }));
            break;
          }
          case ']': Store.selection.length && Store.nudgeOrder(Store.selection, 1); break;
          case '[': Store.selection.length && Store.nudgeOrder(Store.selection, -1); break;
          case 't': case 'T': this.addText(); break;
          case 'g': case 'G': {
            if (e.shiftKey) {
              const l = Store.selected()[0];
              if (l && l.groupId) Store.ungroup(l.groupId);
            } else if (Store.selection.length > 1) {
              Store.group(Store.selection, 'Group');
              U.toast('Grouped');
            }
            break;
          }
          default: break;
        }
      });
    }
  };

  global.App = App;
  document.addEventListener('DOMContentLoaded', () => App.init());
})(window);
