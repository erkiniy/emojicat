/*
 * Document model, selection, undo/redo and persistence.
 *
 * Document shape
 * --------------
 * doc = {
 *   version, name, width, height,
 *   bg: { mode:'transparent'|'solid', color },
 *   groups: [ { id, name, collapsed } ],
 *   layers: [ layer, ... ]           // index 0 = bottom of the stack
 * }
 *
 * layer (shared) = { id, type, name, x, y, rotation, opacity, visible, locked, groupId, flipX, flipY }
 *   type 'emoji' → { char, size }
 *   type 'text'  → { text, size, font, weight, italic, color, thick, stroke, strokeColor,
 *                    shadow, shadowColor, shadowBlur, shadowX, shadowY, tracking }
 */
(function (global) {
  'use strict';

  const VERSION = 1;
  const KEY_CURRENT = 'emojicat.current';
  const KEY_PROJECTS = 'emojicat.projects';
  const KEY_PREFS = 'emojicat.prefs';
  const HISTORY_MAX = 80;

  function blankDoc() {
    return {
      version: VERSION,
      name: 'Untitled',
      width: 900,
      height: 900,
      bg: { mode: 'solid', color: '#11141a', image: null, imageW: 0, imageH: 0, fit: 'cover', imageOpacity: 1 },
      groups: [],
      layers: []
    };
  }

  /* Per-layer effects. A layer only carries an `fx` object once something is
     changed, so untouched documents stay small. */
  const FX_DEFAULTS = {
    blend: 'source-over',
    tint: '#ff4d6d', tintAmount: 0,
    outline: 0, outlineColor: '#ffffff',
    shadow: 0, shadowColor: '#000000', shadowX: 0, shadowY: 10,
    hue: 0, sat: 100, bright: 100, contrast: 100, blur: 0,
    gray: 0, invert: 0
  };

  function fxOf(l) {
    return l.fx ? Object.assign({}, FX_DEFAULTS, l.fx) : FX_DEFAULTS;
  }
  /** Writable fx, created on first use. */
  function fxFor(l) {
    if (!l.fx) l.fx = Object.assign({}, FX_DEFAULTS);
    return l.fx;
  }
  function hasFx(l) {
    if (!l.fx) return false;
    for (const k in FX_DEFAULTS) if (l.fx[k] !== undefined && l.fx[k] !== FX_DEFAULTS[k]) return true;
    return false;
  }

  /** Bring a layer saved by an older version up to date. */
  function migrate(l) {
    if (l.shadow === true) {                      /* text layers used to own their shadow */
      const f = fxFor(l);
      f.shadow = l.shadowBlur == null ? 12 : l.shadowBlur;
      f.shadowColor = l.shadowColor || '#000000';
      f.shadowX = l.shadowX || 0;
      f.shadowY = l.shadowY || 0;
    }
    delete l.shadow; delete l.shadowBlur; delete l.shadowColor;
    delete l.shadowX; delete l.shadowY;
    if (l.sx === undefined) l.sx = 1;
    if (l.sy === undefined) l.sy = 1;
    return l;
  }

  const Store = {
    doc: blankDoc(),
    selection: [],
    projectId: null,
    _listeners: {},
    _past: [],
    _future: [],
    _acting: false,

    /* ── events ─────────────────────────────────────────────────────── */
    on(evt, fn) { (this._listeners[evt] || (this._listeners[evt] = [])).push(fn); },
    emit(evt, payload) { (this._listeners[evt] || []).forEach(fn => fn(payload)); },

    /** Everything changed (layers added/removed/reordered, doc props). */
    changed() { this._dirty = true; this.emit('change'); this.autosave(); },
    /** Live repaint during a gesture — no layers-panel or inspector rebuild. */
    touched() { this.emit('paint'); },
    selectionChanged() { this.emit('select'); },

    /* ── history ────────────────────────────────────────────────────── */
    _snap() { return { doc: U.clone(this.doc), selection: this.selection.slice() }; },
    _restore(s) {
      this.doc = U.clone(s.doc);
      this.selection = s.selection.slice();
      this.changed();
      this.selectionChanged();
    },
    pushUndo() {
      this._past.push(this._snap());
      if (this._past.length > HISTORY_MAX) this._past.shift();
      this._future.length = 0;
      this.emit('history');
    },
    /** One atomic edit: snapshot, mutate, repaint. */
    act(fn) {
      this.pushUndo();
      fn();
      this.changed();
    },
    /** Start of a drag/slider gesture — snapshot once, then call touched() freely. */
    beginAct() {
      if (this._acting) return;
      this._acting = true;
      this.pushUndo();
    },
    endAct() {
      if (!this._acting) return;
      this._acting = false;
      this.changed();
    },
    /** Abandon a gesture: drop its snapshot so it leaves no step to undo. */
    cancelAct() {
      if (!this._acting) return;
      this._acting = false;
      this._past.pop();
      this.emit('history');
    },
    canUndo() { return this._past.length > 0; },
    canRedo() { return this._future.length > 0; },
    undo() {
      if (!this._past.length) return;
      const cur = this._snap();
      this._future.push(cur);
      this._restore(this._past.pop());
      this.emit('history');
      U.toast('Undo');
    },
    redo() {
      if (!this._future.length) return;
      this._past.push(this._snap());
      this._restore(this._future.pop());
      this.emit('history');
      U.toast('Redo');
    },

    /* ── layer helpers ──────────────────────────────────────────────── */
    find(id) { return this.doc.layers.find(l => l.id === id) || null; },
    indexOf(id) { return this.doc.layers.findIndex(l => l.id === id); },
    selected() { return this.selection.map(id => this.find(id)).filter(Boolean); },
    /** Layers the user may transform right now. */
    editable() { return this.selected().filter(l => !l.locked && l.visible); },

    newEmojiLayer(char, x, y, size) {
      return {
        id: U.uid('l'), type: 'emoji', name: char, char: char,
        x: x, y: y, size: size || Math.round(this.doc.width * 0.22),
        sx: 1, sy: 1, rotation: 0, opacity: 1, visible: true, locked: false,
        flipX: false, flipY: false, groupId: null
      };
    },

    /** `size` is the layer's width in doc px; height follows the image's aspect. */
    newImageLayer(img, x, y, size) {
      return {
        id: U.uid('l'), type: 'image', name: img.name || 'Image',
        src: img.src, iw: img.w, ih: img.h,
        x: x, y: y, size: size || Math.round(this.doc.width * 0.6),
        sx: 1, sy: 1, rotation: 0, opacity: 1, visible: true, locked: false,
        flipX: false, flipY: false, groupId: null
      };
    },

    newTextLayer(text, x, y) {
      return {
        id: U.uid('l'), type: 'text', name: text || 'Text', text: text || 'Text',
        x: x, y: y, size: Math.round(this.doc.width * 0.14),
        font: 'Impact, "Arial Black", system-ui, sans-serif',
        weight: 700, italic: false, color: '#ffffff',
        stroke: 6, strokeColor: '#000000',
        thick: 0,            // extra weight in the fill colour, as a fraction of the size
        bg: '',              // '' | 'light' | 'dark' | 'fill': a box behind each line
        bgColor: '',         // the box's colour when bg is 'fill'
        bgAlpha: null,       // the box's opacity; null keeps the default for its kind
        tracking: 0,
        sx: 1, sy: 1, rotation: 0, opacity: 1, visible: true, locked: false,
        flipX: false, flipY: false, groupId: null
      };
    },

    add(layers, opts) {
      const list = Array.isArray(layers) ? layers : [layers];
      if (!list.length) return;
      this.act(() => {
        this.doc.layers.push.apply(this.doc.layers, list);
        this.selection = list.map(l => l.id);
      });
      this.selectionChanged();
      if (!opts || !opts.silent) U.status(list.length + ' layer' + (list.length > 1 ? 's' : '') + ' added');
    },

    remove(ids) {
      const set = new Set(ids);
      if (!set.size) return;
      this.act(() => {
        this.doc.layers = this.doc.layers.filter(l => !set.has(l.id));
        this.selection = this.selection.filter(id => !set.has(id));
        this.pruneGroups();
      });
      this.selectionChanged();
    },

    duplicate(ids) {
      const copies = [];
      this.act(() => {
        const groupMap = {};
        ids.forEach(id => {
          const l = this.find(id);
          if (!l) return;
          const c = U.clone(l);
          c.id = U.uid('l');
          c.x += 24; c.y += 24;
          if (c.groupId) {
            if (!groupMap[c.groupId]) {
              const g = this.doc.groups.find(g => g.id === c.groupId);
              const ng = { id: U.uid('g'), name: (g ? g.name : 'Group') + ' copy', collapsed: g ? g.collapsed : true };
              this.doc.groups.push(ng);
              groupMap[c.groupId] = ng.id;
            }
            c.groupId = groupMap[c.groupId];
          }
          this.doc.layers.push(c);
          copies.push(c.id);
        });
        this.selection = copies;
      });
      this.selectionChanged();
      return copies;
    },

    /** dir: +1 forward (towards the top), -1 backward. */
    nudgeOrder(ids, dir) {
      const order = this.doc.layers.map(l => l.id);
      const chosen = new Set(ids);
      this.act(() => {
        const arr = this.doc.layers;
        if (dir > 0) {
          for (let i = arr.length - 2; i >= 0; i--) {
            if (chosen.has(arr[i].id) && !chosen.has(arr[i + 1].id)) {
              const t = arr[i]; arr[i] = arr[i + 1]; arr[i + 1] = t;
            }
          }
        } else {
          for (let i = 1; i < arr.length; i++) {
            if (chosen.has(arr[i].id) && !chosen.has(arr[i - 1].id)) {
              const t = arr[i]; arr[i] = arr[i - 1]; arr[i - 1] = t;
            }
          }
        }
      });
      return order;
    },

    toFrontBack(ids, front) {
      const set = new Set(ids);
      this.act(() => {
        const keep = this.doc.layers.filter(l => !set.has(l.id));
        const move = this.doc.layers.filter(l => set.has(l.id));
        this.doc.layers = front ? keep.concat(move) : move.concat(keep);
      });
    },

    /** Move the layers in `ids` so they sit directly above index `targetIndex`. */
    reorderTo(ids, targetIndex) {
      const set = new Set(ids);
      this.act(() => {
        const arr = this.doc.layers;
        const moving = arr.filter(l => set.has(l.id));
        const rest = arr.filter(l => !set.has(l.id));
        let at = U.clamp(targetIndex, 0, rest.length);
        this.doc.layers = rest.slice(0, at).concat(moving, rest.slice(at));
      });
    },

    group(ids, name) {
      if (ids.length < 2) return null;
      const g = { id: U.uid('g'), name: name || 'Group', collapsed: true };
      this.act(() => {
        this.doc.groups.push(g);
        const set = new Set(ids);
        this.doc.layers.forEach(l => { if (set.has(l.id)) l.groupId = g.id; });
        /* keep grouped layers contiguous, anchored at the topmost member */
        const moving = this.doc.layers.filter(l => set.has(l.id));
        const rest = this.doc.layers.filter(l => !set.has(l.id));
        let at = rest.length;
        const topIdx = Math.max.apply(null, ids.map(id => this.indexOf(id)));
        at = U.clamp(topIdx - moving.length + 1, 0, rest.length);
        this.doc.layers = rest.slice(0, at).concat(moving, rest.slice(at));
      });
      return g;
    },

    ungroup(groupId) {
      this.act(() => {
        this.doc.layers.forEach(l => { if (l.groupId === groupId) l.groupId = null; });
        this.doc.groups = this.doc.groups.filter(g => g.id !== groupId);
      });
    },

    pruneGroups() {
      const used = new Set(this.doc.layers.map(l => l.groupId).filter(Boolean));
      this.doc.groups = this.doc.groups.filter(g => used.has(g.id));
    },

    groupMembers(groupId) { return this.doc.layers.filter(l => l.groupId === groupId); },

    select(ids, additive) {
      const next = additive ? this.selection.slice() : [];
      (Array.isArray(ids) ? ids : [ids]).forEach(id => {
        if (!id) return;
        const i = next.indexOf(id);
        if (i >= 0 && additive) next.splice(i, 1);
        else if (i < 0) next.push(id);
      });
      this.selection = next;
      this.selectionChanged();
      this.touched();
    },
    clearSelection() { this.selection = []; this.selectionChanged(); this.touched(); },
    selectAll() { this.selection = this.doc.layers.filter(l => l.visible && !l.locked).map(l => l.id); this.selectionChanged(); this.touched(); },

    /* ── persistence ────────────────────────────────────────────────── */
    load(doc, projectId) {
      this.doc = Object.assign(blankDoc(), doc);
      if (!Array.isArray(this.doc.groups)) this.doc.groups = [];
      this.doc.bg = Object.assign({ mode: 'solid', color: '#11141a', image: null, imageW: 0, imageH: 0, fit: 'cover', imageOpacity: 1 }, this.doc.bg);
      this.doc.layers.forEach(migrate);
      this.projectId = projectId || null;
      this.selection = [];
      this._past.length = 0; this._future.length = 0;
      this.changed();
      this.selectionChanged();
      this.emit('history');
    },

    reset() { this.load(blankDoc(), null); },

    autosave: U.debounce(function () {
      let ok = false;
      Store._dirty = false;
      try {
        ok = U.storage.set(KEY_CURRENT, JSON.stringify({ doc: Store.doc, projectId: Store.projectId, at: Date.now() }));
      } catch (e) { ok = false; }
      /* pictures are stored inside the project, so a few photos can fill the quota */
      if (!ok && U.storage.persistent && !Store._warnedQuota) {
        Store._warnedQuota = true;
        U.toast('Too big to autosave — keep a copy with Open ▸ Export file', 4200);
      }
    }, 450),
    _warnedQuota: false,
    _dirty: false,

    /** Write the open document now, without waiting for the autosave delay. */
    flush() {
      this._dirty = false;
      try {
        U.storage.set(KEY_CURRENT, JSON.stringify({ doc: Store.doc, projectId: Store.projectId, at: Date.now() }));
      } catch (e) { /* nothing more to try */ }
    },

    /**
     * Save only if a change is still waiting for the autosave delay. Used when the app is
     * hidden: writing unconditionally would let an idle tab overwrite a newer save from
     * another one.
     */
    flushPending() { if (this._dirty) this.flush(); },

    restoreAutosave() {
      const raw = U.storage.get(KEY_CURRENT);
      if (!raw) return false;
      try {
        const o = JSON.parse(raw);
        if (!o || !o.doc || !o.doc.layers || !o.doc.layers.length) return false;
        this.load(o.doc, o.projectId);
        return true;
      } catch (e) { return false; }
    },

    projects() {
      try { return JSON.parse(U.storage.get(KEY_PROJECTS) || '{}'); } catch (e) { return {}; }
    },
    saveProject() {
      const all = this.projects();
      if (!this.projectId) this.projectId = U.uid('p');
      all[this.projectId] = { name: this.doc.name || 'Untitled', updated: Date.now(), doc: this.doc };
      try {
        return U.storage.set(KEY_PROJECTS, JSON.stringify(all));
      } catch (e) { return false; }
    },
    openProject(id) {
      const p = this.projects()[id];
      if (!p) return false;
      this.load(p.doc, id);
      return true;
    },
    deleteProject(id) {
      const all = this.projects();
      delete all[id];
      U.storage.set(KEY_PROJECTS, JSON.stringify(all));
      if (this.projectId === id) this.projectId = null;
    },

    prefs() {
      try { return JSON.parse(U.storage.get(KEY_PREFS) || '{}'); } catch (e) { return {}; }
    },
    setPref(k, v) {
      const p = this.prefs();
      p[k] = v;
      U.storage.set(KEY_PREFS, JSON.stringify(p));
    }
  };

  Store.blankDoc = blankDoc;
  Store.FX_DEFAULTS = FX_DEFAULTS;
  Store.fxOf = fxOf;
  Store.fxFor = fxFor;
  Store.hasFx = hasFx;
  global.Store = Store;
})(window);
