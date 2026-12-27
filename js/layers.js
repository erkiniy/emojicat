/*
 * Layers panel: stack order (top of the list = front), groups, visibility,
 * locking, inline rename and drag-to-reorder.
 */
(function (global) {
  'use strict';

  const Layers = {
    root: null,
    dragIds: null,

    init() {
      this.root = U.$('#layersList');
      this.root.addEventListener('dragover', e => {
        if (!this.dragIds) return;
        e.preventDefault();
        const row = e.target.closest('.lrow');
        U.$$('.lrow', this.root).forEach(r => r.classList.remove('drop-above', 'drop-below'));
        if (!row) return;
        const r = row.getBoundingClientRect();
        row.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-above' : 'drop-below');
      });
      this.root.addEventListener('drop', e => {
        e.preventDefault();
        const row = e.target.closest('.lrow');
        U.$$('.lrow', this.root).forEach(r => r.classList.remove('drop-above', 'drop-below'));
        if (!row || !this.dragIds) return;
        const r = row.getBoundingClientRect();
        const above = e.clientY < r.top + r.height / 2;      // visually above = nearer the front
        this.drop(row.dataset.ref, above);
      });
      this.root.addEventListener('dragend', () => {
        this.dragIds = null;
        U.$$('.lrow', this.root).forEach(r => r.classList.remove('drop-above', 'drop-below', 'dragging'));
      });

      Store.on('change', () => this.render());
      Store.on('select', () => this.markSelection());
    },

    drop(refId, above) {
      const moving = this.dragIds.slice();
      if (moving.indexOf(refId) >= 0) return;
      const set = new Set(moving);
      const rest = Store.doc.layers.filter(l => !set.has(l.id));
      const refIdx = rest.findIndex(l => l.id === refId);
      if (refIdx < 0) return;
      Store.reorderTo(moving, above ? refIdx + 1 : refIdx);
      this.dragIds = null;
    },

    render() {
      const list = Store.doc.layers;
      const root = this.root;
      root.innerHTML = '';
      if (!list.length) {
        root.appendChild(U.el('div', {
          class: 'layers-empty',
          text: 'Empty canvas — pick an emoji on the left to start.'
        }));
        return;
      }

      const frag = document.createDocumentFragment();
      const seenGroups = new Set();

      for (let i = list.length - 1; i >= 0; i--) {
        const l = list[i];
        if (l.groupId) {
          if (!seenGroups.has(l.groupId)) {
            seenGroups.add(l.groupId);
            const g = Store.doc.groups.find(x => x.id === l.groupId);
            if (g) frag.appendChild(this.groupRow(g));
            const members = Store.groupMembers(l.groupId);
            if (g && !g.collapsed) {
              for (let j = members.length - 1; j >= 0; j--) frag.appendChild(this.layerRow(members[j], true));
            }
          }
          continue;
        }
        frag.appendChild(this.layerRow(l, false));
      }
      root.appendChild(frag);
      this.markSelection();
    },

    groupRow(g) {
      const members = Store.groupMembers(g.id);
      const ids = members.map(m => m.id);
      const allVisible = members.every(m => m.visible);
      const anyLocked = members.some(m => m.locked);

      const caret = U.el('button', {
        class: 'lcaret', text: g.collapsed ? '▸' : '▾', title: 'Expand / collapse',
        onclick: e => { e.stopPropagation(); g.collapsed = !g.collapsed; Store.changed(); }
      });

      const row = U.el('div', {
        class: 'lrow lgroup', 'data-ref': members.length ? members[members.length - 1].id : '',
        draggable: 'true',
        ondragstart: e => { this.dragIds = ids; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'g'); },
        onclick: e => Store.select(ids, e.shiftKey || e.metaKey || e.ctrlKey || App.multiSelect)
      }, [
        this.grip(ids),
        caret,
        U.el('div', { class: 'lthumb' }, members.length && members[0].char ? EmojiRender.node(members[0].char) : 'T'),
        U.el('div', { class: 'lname', text: g.name + '  (' + members.length + ')', title: 'Double-click to rename', ondblclick: e => this.rename(e.currentTarget, v => { g.name = v; Store.changed(); }, g.name) }),
        U.el('button', {
          class: 'lbtn' + (allVisible ? '' : ' off'), text: allVisible ? '👁' : '🚫', title: 'Show / hide group',
          onclick: e => { e.stopPropagation(); Store.act(() => members.forEach(m => m.visible = !allVisible)); }
        }),
        U.el('button', {
          class: 'lbtn' + (anyLocked ? '' : ' off'), text: anyLocked ? '🔒' : '🔓', title: 'Lock / unlock group',
          onclick: e => { e.stopPropagation(); Store.act(() => members.forEach(m => m.locked = !anyLocked)); }
        }),
        U.el('button', {
          class: 'lbtn', text: '⤫', title: 'Ungroup',
          onclick: e => { e.stopPropagation(); Store.ungroup(g.id); }
        })
      ]);
      return row;
    },

    layerRow(l, child) {
      let thumb;
      if (l.type === 'emoji') thumb = U.el('div', { class: 'lthumb' }, EmojiRender.node(l.char));
      else if (l.type === 'image') {
        thumb = U.el('div', { class: 'lthumb pic' });
        thumb.style.backgroundImage = 'url("' + l.src + '")';
      } else {
        /* a one- or two-character text is a face part: show the character itself */
        const parts = U.graphemes(String(l.text || '').trim());
        thumb = U.el('div', { class: 'lthumb text', text: parts.length && parts.length <= 2 ? parts.join('') : 'T' });
      }

      const name = U.el('div', {
        class: 'lname' + (l.locked ? ' locked' : ''),
        text: l.name || (l.type === 'emoji' ? l.char : l.type === 'image' ? 'Image' : l.text),
        title: 'Double-click to rename',
        ondblclick: e => this.rename(e.currentTarget, v => { l.name = v; Store.changed(); }, l.name || '')
      });

      return U.el('div', {
        class: 'lrow' + (child ? ' child' : ''), 'data-id': l.id, 'data-ref': l.id,
        draggable: 'true',
        ondragstart: e => {
          this.dragIds = Store.selection.indexOf(l.id) >= 0 && Store.selection.length > 1 ? Store.selection.slice() : [l.id];
          e.currentTarget.classList.add('dragging');
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', l.id);
        },
        onclick: e => Store.select(l.id, e.shiftKey || e.metaKey || e.ctrlKey || App.multiSelect)
      }, [
        this.grip(() => Store.selection.indexOf(l.id) >= 0 && Store.selection.length > 1 ? Store.selection.slice() : [l.id]),
        thumb, name,
        Store.hasFx(l) ? U.el('span', { class: 'lfx', text: '✨', title: 'Has effects' }) : null,
        U.el('button', {
          class: 'lbtn' + (l.visible ? '' : ' off'), text: l.visible ? '👁' : '🚫', title: 'Show / hide',
          onclick: e => { e.stopPropagation(); Store.act(() => { l.visible = !l.visible; }); }
        }),
        U.el('button', {
          class: 'lbtn' + (l.locked ? '' : ' off'), text: l.locked ? '🔒' : '🔓', title: 'Lock',
          onclick: e => { e.stopPropagation(); Store.act(() => { l.locked = !l.locked; }); }
        })
      ]);
    },

    /**
     * A handle for restacking by touch. HTML drag-and-drop does not start from a
     * finger, so the grip follows the pointer itself and reuses the same drop logic.
     */
    grip(ids) {
      return U.el('span', {
        class: 'lgrip', text: '\u2261', title: 'Drag to restack',
        onclick: e => e.stopPropagation(),
        onpointerdown: e => {
          e.preventDefault();
          e.stopPropagation();
          const row = e.currentTarget.closest('.lrow');
          const clear = () => U.$$('.lrow', this.root).forEach(r => r.classList.remove('drop-above', 'drop-below'));
          let ref = null, above = false;
          this.dragIds = typeof ids === 'function' ? ids() : ids.slice();
          row.classList.add('dragging');

          const move = ev => {
            const el = document.elementFromPoint(ev.clientX, ev.clientY);
            const over = el && el.closest('.lrow');
            clear();
            ref = null;
            if (over && over !== row && this.root.contains(over)) {
              const r = over.getBoundingClientRect();
              above = ev.clientY < r.top + r.height / 2;
              ref = over.dataset.ref;
              over.classList.add(above ? 'drop-above' : 'drop-below');
            }
            /* keep going when the finger reaches the top or bottom of a long list */
            const box = this.root.getBoundingClientRect();
            if (ev.clientY < box.top + 36) this.root.scrollTop -= 14;
            else if (ev.clientY > box.bottom - 36) this.root.scrollTop += 14;
          };
          const up = () => {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            document.removeEventListener('pointercancel', up);
            clear();
            row.classList.remove('dragging');
            if (ref) this.drop(ref, above);
            this.dragIds = null;
          };
          document.addEventListener('pointermove', move);
          document.addEventListener('pointerup', up);
          document.addEventListener('pointercancel', up);
        }
      });
    },

    rename(node, commit, current) {
      const input = U.el('input', { type: 'text', value: current || '' });
      node.textContent = '';
      node.appendChild(input);
      input.focus();
      input.select();
      const done = ok => {
        const v = input.value.trim();
        if (ok && v) commit(v); else Store.changed();
      };
      input.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Enter') done(true);
        if (e.key === 'Escape') done(false);
      });
      input.addEventListener('blur', () => done(true));
      input.addEventListener('click', e => e.stopPropagation());
    },

    markSelection() {
      const sel = new Set(Store.selection);
      U.$$('.lrow', this.root).forEach(r => {
        const id = r.dataset.id;
        r.classList.toggle('sel', id ? sel.has(id) : false);
      });
      /* highlight group rows whose members are all selected */
      Store.doc.groups.forEach(g => {
        const members = Store.groupMembers(g.id);
        if (!members.length) return;
        const all = members.every(m => sel.has(m.id));
        const row = U.$$('.lrow.lgroup', this.root).find(r => r.dataset.ref === members[members.length - 1].id);
        if (row) row.classList.toggle('sel', all);
      });
    }
  };

  global.Layers = Layers;
})(window);
