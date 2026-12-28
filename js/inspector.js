/*
 * Right-hand properties panel. Rebuilt when the selection changes; values are
 * refreshed in place while dragging so sliders keep focus.
 */
(function (global) {
  'use strict';

  const FONTS = [
    ['Impact, "Arial Black", system-ui, sans-serif', 'Impact / heavy'],
    ['"Arial Black", Impact, sans-serif', 'Arial Black'],
    ['"Comic Sans MS", "Chalkboard SE", cursive', 'Comic'],
    ['Georgia, "Times New Roman", serif', 'Georgia'],
    ['"Courier New", ui-monospace, monospace', 'Typewriter'],
    ['"Trebuchet MS", system-ui, sans-serif', 'Trebuchet'],
    ['"Brush Script MT", "Snell Roundhand", cursive', 'Script'],
    ['Papyrus, "Luminari", fantasy', 'Papyrus'],
    ['"American Typewriter", Rockwell, serif', 'Slab'],
    ['system-ui, -apple-system, sans-serif', 'System UI']
  ];

  const BLENDS = [
    ['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'],
    ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'],
    ['color-dodge', 'Dodge'], ['hard-light', 'Hard light'], ['soft-light', 'Soft light'],
    ['difference', 'Difference'], ['hue', 'Hue'], ['saturation', 'Saturation'],
    ['color', 'Colour'], ['luminosity', 'Luminosity']
  ];

  /* One-click looks. Each one replaces the layer's effects wholesale. */
  const PRESETS = [
    { name: 'None', hint: 'Remove every effect', fx: {}, opacity: 1 },
    { name: 'Sticker', hint: 'White cut-out border and a soft shadow',
      fx: { outline: 11, outlineColor: '#ffffff', shadow: 16, shadowColor: '#000000', shadowY: 9 } },
    { name: 'Glow', hint: 'Warm halo',
      fx: { shadow: 34, shadowColor: '#ffd34d', shadowY: 0, bright: 110 } },
    { name: 'Neon', hint: 'Electric edge',
      fx: { outline: 4, outlineColor: '#5ac8fa', shadow: 28, shadowColor: '#5ac8fa', shadowY: 0, sat: 170, bright: 115 } },
    { name: 'Noir', hint: 'Black and white, punchy', fx: { gray: 100, contrast: 135 } },
    { name: 'Ghost', hint: 'Pale and slightly blurred',
      fx: { tint: '#ffffff', tintAmount: 0.45, blur: 1.5, bright: 115 }, opacity: 0.5 },
    { name: 'Shadow', hint: 'Flat silhouette',
      fx: { tint: '#000000', tintAmount: 1, bright: 100 } },
    { name: 'Candy', hint: 'Shifted hue, extra punch', fx: { hue: 190, sat: 160 } },
    { name: 'Emboss', hint: 'Lifted off the page',
      fx: { shadow: 6, shadowColor: '#000000', shadowY: 5, contrast: 115 } }
  ];

  const Inspector = {
    root: null,
    bound: [],       // [{input, get}] refreshed in place

    init() {
      this.root = U.$('#inspector');
      Store.on('select', () => this.build());
      Store.on('change', () => this.refresh());
      Store.on('paint', () => this.refresh());
      this.build();
    },

    /* ── control factories ──────────────────────────────────────────── */
    row(label, control, valueNode) {
      return U.el('div', { class: 'field' }, [
        U.el('label', { text: label }),
        U.el('div', { class: 'grow' }, control),
        valueNode || null
      ]);
    },

    slider(label, get, set, min, max, step, fmt) {
      const val = U.el('div', { class: 'val', text: fmt(get()) });
      const input = U.el('input', {
        type: 'range', min: min, max: max, step: step, value: get(),
        oninput: e => {
          Store.beginAct();
          set(parseFloat(e.target.value));
          val.textContent = fmt(get());
          Store.touched();
        },
        onchange: () => Store.endAct()
      });
      this.bound.push({ node: input, apply: () => { input.value = get(); val.textContent = fmt(get()); } });
      return this.row(label, input, val);
    },

    num(label, get, set, step) {
      const input = U.el('input', {
        type: 'number', step: step || 1, value: U.round(get(), 1),
        oninput: e => {
          const v = parseFloat(e.target.value);
          if (isNaN(v)) return;
          Store.beginAct(); set(v); Store.touched();
        },
        onchange: () => Store.endAct()
      });
      this.bound.push({ node: input, apply: () => { input.value = U.round(get(), 1); } });
      return U.el('div', { class: 'minifield' }, [U.el('span', { text: label }), input]);
    },

    color(label, get, set) {
      const input = U.el('input', {
        type: 'color', value: get(),
        oninput: e => { Store.beginAct(); set(e.target.value); Store.touched(); },
        onchange: () => Store.endAct()
      });
      this.bound.push({ node: input, apply: () => { input.value = get(); } });
      return this.row(label, input);
    },

    toggle(label, get, set, rebuild) {
      return U.el('button', {
        class: 'btn sm' + (get() ? ' on' : ''), text: label,
        onclick: e => {
          Store.act(() => set(!get()));
          if (rebuild) this.build();
          else e.target.classList.toggle('on', !!get());
        }
      });
    },

    section(title, children, key) {
      const kids = children.filter(Boolean);
      if (!key) return U.el('div', { class: 'insp-sec' }, [U.el('h4', { text: title })].concat(kids));

      const open = Store.prefs()['sec_' + key] !== false;
      const head = U.el('h4', {
        class: 'folds' + (open ? ' open' : ''),
        onclick: () => { Store.setPref('sec_' + key, !open); this.build(); }
      }, [U.el('span', { class: 'caret', text: open ? '\u25BE' : '\u25B8' }), document.createTextNode(title)]);
      return U.el('div', { class: 'insp-sec' }, [head].concat(open ? kids : []));
    },

    /* ── effects ────────────────────────────────────────────────────── */
    fxGet(layers, key) { return Store.fxOf(layers[0])[key]; },
    fxSet(layers, key, v) { layers.forEach(l => { Store.fxFor(l)[key] = v; }); },

    fxSlider(layers, label, key, min, max, step, fmt) {
      return this.slider(label, () => this.fxGet(layers, key), v => this.fxSet(layers, key, v), min, max, step, fmt);
    },
    fxColor(layers, label, key) {
      return this.color(label, () => this.fxGet(layers, key), v => this.fxSet(layers, key, v));
    },
    fxToggle(layers, label, key) {
      return this.toggle(label, () => this.fxGet(layers, key) > 0, v => this.fxSet(layers, key, v ? 100 : 0));
    },

    applyPreset(layers, preset) {
      Store.act(() => layers.forEach(l => {
        const f = Store.fxFor(l);
        Object.assign(f, Store.FX_DEFAULTS);
        Object.assign(f, preset.fx);
        if (preset.opacity !== undefined) l.opacity = preset.opacity;
      }));
      this.build();
    },

    fxSection(layers) {
      const pc = v => Math.round(v) + '%';
      const px = v => Math.round(v) + 'px';

      const presetRow = (list) => U.el('div', { class: 'btn-row' }, list.map(p =>
        U.el('button', { class: 'btn sm', text: p.name, title: p.hint || p.name, onclick: () => this.applyPreset(layers, p) })));

      const blend = U.el('select', {
        onchange: e => Store.act(() => this.fxSet(layers, 'blend', e.target.value))
      }, BLENDS.map(b => U.el('option', { value: b[0], text: b[1], selected: b[0] === this.fxGet(layers, 'blend') })));

      return this.section('Effects', [
        presetRow(PRESETS.slice(0, 3)),
        presetRow(PRESETS.slice(3, 6)),
        presetRow(PRESETS.slice(6)),
        U.el('div', { class: 'fx-rule' }),
        this.fxColor(layers, 'Tint', 'tint'),
        this.fxSlider(layers, 'Amount', 'tintAmount', 0, 1, 0.01, v => Math.round(v * 100) + '%'),
        this.fxSlider(layers, 'Outline', 'outline', 0, 40, 1, px),
        this.fxColor(layers, 'Colour', 'outlineColor'),
        U.el('div', { class: 'fx-rule' }),
        this.fxSlider(layers, 'Shadow', 'shadow', 0, 80, 1, px),
        this.fxColor(layers, 'Shadow', 'shadowColor'),
        U.el('div', { class: 'field2' }, [
          this.num('dx', () => this.fxGet(layers, 'shadowX'), v => this.fxSet(layers, 'shadowX', v)),
          this.num('dy', () => this.fxGet(layers, 'shadowY'), v => this.fxSet(layers, 'shadowY', v))
        ]),
        U.el('div', { class: 'fx-rule' }),
        this.fxSlider(layers, 'Hue', 'hue', 0, 360, 1, v => Math.round(v) + '\u00B0'),
        this.fxSlider(layers, 'Saturate', 'sat', 0, 300, 1, pc),
        this.fxSlider(layers, 'Bright', 'bright', 20, 220, 1, pc),
        this.fxSlider(layers, 'Contrast', 'contrast', 20, 220, 1, pc),
        this.fxSlider(layers, 'Blur', 'blur', 0, 30, 0.5, px),
        this.row('Blend', blend),
        U.el('div', { class: 'btn-row' }, [
          this.fxToggle(layers, 'B&W', 'gray'),
          this.fxToggle(layers, 'Invert', 'invert'),
          U.el('button', {
            class: 'btn sm', text: 'Clear',
            onclick: () => { Store.act(() => layers.forEach(l => { delete l.fx; })); this.build(); }
          })
        ])
      ], 'fx');
    },

    /* ── the panel ──────────────────────────────────────────────────── */
    build() {
      this.bound = [];
      const root = this.root;
      root.innerHTML = '';
      const sel = Store.selected();

      if (!sel.length) {
        root.appendChild(U.el('div', {
          class: 'insp-empty',
          html: 'Nothing selected.<br><br>Click an emoji on the left to drop it in,<br>then drag it on the canvas.<br><br>' +
            '<b>Shift-click</b> to select several · <b>G</b> to group<br><b>⌥drag</b> duplicates · <b>⌫</b> deletes'
        }));
        return;
      }

      if (sel.length > 1) { this.buildMulti(sel); return; }
      this.buildSingle(sel[0]);
    },

    buildMulti(sel) {
      const root = this.root;
      root.appendChild(this.section(sel.length + ' layers selected', [
        U.el('div', { class: 'btn-row' }, [
          U.el('button', { class: 'btn sm', text: 'Group', onclick: () => { const g = Store.group(Store.selection, 'Group'); if (g) U.toast('Grouped'); } }),
          U.el('button', { class: 'btn sm', text: 'Duplicate', onclick: () => Store.duplicate(Store.selection) }),
          U.el('button', { class: 'btn sm danger', text: 'Delete', onclick: () => Store.remove(Store.selection) })
        ])
      ]));
      root.appendChild(this.fxSection(sel));
      root.appendChild(this.alignSection(sel));
      root.appendChild(this.section('All selected', [
        this.slider('Opacity', () => sel[0].opacity, v => sel.forEach(l => l.opacity = v), 0, 1, 0.01, v => Math.round(v * 100) + '%'),
        U.el('div', { class: 'btn-row' }, [
          U.el('button', { class: 'btn sm', text: 'Flip \u2194', onclick: () => Store.act(() => sel.forEach(l => l.flipX = !l.flipX)) }),
          U.el('button', { class: 'btn sm', text: 'To front', onclick: () => Store.toFrontBack(Store.selection, true) }),
          U.el('button', { class: 'btn sm', text: 'To back', onclick: () => Store.toFrontBack(Store.selection, false) })
        ])
      ]));
    },

    alignSection(sel) {
      const target = () => {
        if (sel.length > 1) return Renderer.bounds(sel);
        return { x: 0, y: 0, w: Store.doc.width, h: Store.doc.height, cx: Store.doc.width / 2, cy: Store.doc.height / 2 };
      };
      const apply = fn => Store.act(() => { const t = target(); sel.forEach(l => fn(l, t, Renderer.size(l))); });
      const b = (txt, title, fn) => U.el('button', { class: 'btn sm', text: txt, title: title, onclick: () => apply(fn) });
      return this.section('Align', [
        U.el('div', { class: 'btn-row' }, [
          b('⇤', 'Align left', (l, t, s) => l.x = t.x + s.w / 2),
          b('↔', 'Centre horizontally', (l, t) => l.x = t.cx),
          b('⇥', 'Align right', (l, t, s) => l.x = t.x + t.w - s.w / 2)
        ]),
        U.el('div', { class: 'btn-row' }, [
          b('⤒', 'Align top', (l, t, s) => l.y = t.y + s.h / 2),
          b('↕', 'Centre vertically', (l, t) => l.y = t.cy),
          b('⤓', 'Align bottom', (l, t, s) => l.y = t.y + t.h - s.h / 2)
        ])
      ]);
    },

    buildSingle(l) {
      const root = this.root;

      if (l.type === 'image') {
        const thumb = U.el('div', { class: 'insp-thumb' });
        thumb.style.backgroundImage = 'url("' + l.src + '")';
        root.appendChild(thumb);
        root.appendChild(this.section('Picture', [
          U.el('div', { class: 'btn-row' }, [
            U.el('button', {
              class: 'btn sm', text: 'Replace…', title: 'Swap in a different picture',
              onclick: () => { App.replaceImage = l.id; U.$('#imgInput').click(); }
            }),
            U.el('button', { class: 'btn sm', text: 'Duplicate', onclick: () => Store.duplicate([l.id]) }),
            U.el('button', { class: 'btn sm danger', text: 'Delete', onclick: () => Store.remove([l.id]) })
          ]),
          this.slider('Width', () => l.size, v => l.size = v, 16, Math.round(Store.doc.width * 2.5), 1, v => Math.round(v) + 'px'),
          U.el('div', { class: 'btn-row' }, [
            U.el('button', {
              class: 'btn sm', text: 'Fill canvas', title: 'Cover the whole canvas',
              onclick: () => Store.act(() => {
                const d = Store.doc, r = (l.ih || 1) / (l.iw || 1);
                l.size = Math.max(d.width, d.height / r);
                l.sx = 1; l.sy = 1; l.rotation = 0;
                l.x = d.width / 2; l.y = d.height / 2;
              })
            }),
            U.el('button', {
              class: 'btn sm', text: 'Actual size',
              onclick: () => Store.act(() => { l.size = l.iw; l.sx = 1; l.sy = 1; })
            }),
            U.el('button', {
              class: 'btn sm', text: 'To background', title: 'Move this picture behind everything',
              onclick: () => {
                App.setBackgroundImage({ src: l.src, w: l.iw, h: l.ih, name: l.name });
                Store.remove([l.id]);
              }
            })
          ]),
          U.el('p', { class: 'img-meta', text: l.iw + ' × ' + l.ih + ' source pixels' })
        ]));
      } else if (l.type === 'emoji') {
        root.appendChild(U.el('div', { class: 'emoji-preview' }, EmojiRender.node(l.char)));
        root.appendChild(this.section('Emoji', [
          U.el('div', { class: 'btn-row' }, [
            U.el('button', {
              class: 'btn sm', text: 'Replace…',
              title: 'Pick a new emoji from the left panel',
              onclick: () => { App.replaceMode = l.id; U.$('#emojiSearch').focus(); U.toast('Pick a replacement on the left'); }
            }),
            U.el('button', { class: 'btn sm', text: 'Duplicate', onclick: () => Store.duplicate([l.id]) }),
            U.el('button', { class: 'btn sm danger', text: 'Delete', onclick: () => Store.remove([l.id]) })
          ]),
          this.slider('Size', () => l.size, v => l.size = v, 8, Math.round(Store.doc.width * 2), 1, v => Math.round(v) + 'px')
        ]));
      } else {
        const ta = U.el('textarea', {
          spellcheck: 'false',
          oninput: e => {
            Store.beginAct();
            l.text = e.target.value;
            if (!l.renamed) l.name = e.target.value.split('\n')[0].slice(0, 22) || 'Text';
            Store.touched();
          },
          onchange: () => { Store.endAct(); }
        });
        ta.value = l.text;
        const fontSel = U.el('select', {
          onchange: e => Store.act(() => { l.font = e.target.value; })
        }, FONTS.map(f => U.el('option', { value: f[0], text: f[1], selected: f[0] === l.font })));

        root.appendChild(this.section('Text', [
          ta,
          this.row('Font', fontSel),
          this.slider('Size', () => l.size, v => l.size = v, 8, Math.round(Store.doc.width), 1, v => Math.round(v) + 'px'),
          this.slider('Weight', () => l.thick || 0, v => l.thick = v, 0, 0.2, 0.005, v => Math.round(v * 100) + '%'),
          this.slider('Tracking', () => l.tracking || 0, v => l.tracking = v, -20, 60, 1, v => Math.round(v)),
          U.el('div', { class: 'btn-row' }, [
            this.toggle('Bold', () => l.weight >= 700, v => l.weight = v ? 700 : 400),
            this.toggle('Italic', () => !!l.italic, v => l.italic = v),
            U.el('button', { class: 'btn sm', text: 'Duplicate', onclick: () => Store.duplicate([l.id]) })
          ])
        ]));

        root.appendChild(this.section('Fill & outline', [
          this.color('Colour', () => l.color, v => l.color = v),
          this.slider('Outline', () => l.stroke || 0, v => l.stroke = v, 0, 40, 1, v => Math.round(v) + 'px'),
          this.color('Outline', () => l.strokeColor, v => l.strokeColor = v),
          this.row('Background', U.el('select', {
            onchange: e => {
              Store.act(() => {
                l.bg = e.target.value;
                l.bgAlpha = null;
                if (l.bg === 'fill' && !l.bgColor) l.bgColor = '#8e2d57';
              });
              this.build();         // the colour and opacity rows depend on the kind
            }
          }, [['', 'None'], ['light', 'Light'], ['dark', 'Dark'], ['fill', 'Colour']].map(o =>
            U.el('option', { value: o[0], text: o[1], selected: (l.bg || '') === o[0] })))),
          ...(l.bg === 'fill' ? [this.color('Box colour', () => l.bgColor || '#ffffff', v => l.bgColor = v)] : []),
          ...(l.bg ? [this.slider('Box opacity',
            () => l.bgAlpha == null ? (l.bg === 'fill' ? 1 : 0.75) : l.bgAlpha,
            v => l.bgAlpha = v, 0.05, 1, 0.01, v => Math.round(v * 100) + '%')] : []),
          U.el('p', { class: 'note', text: 'Drop shadow and glow live in Effects below.' })
        ]));
      }

      root.appendChild(this.section('Transform', [
        U.el('div', { class: 'field2' }, [
          this.num('X', () => l.x, v => l.x = v),
          this.num('Y', () => l.y, v => l.y = v)
        ]),
        this.slider('Rotate', () => l.rotation || 0, v => l.rotation = v, -180, 180, 1, v => Math.round(v) + '°'),
        this.slider('Opacity', () => l.opacity, v => l.opacity = v, 0, 1, 0.01, v => Math.round(v * 100) + '%'),
        U.el('div', { class: 'field2' }, [
          this.num('W×', () => l.sx || 1, v => l.sx = Math.max(0.02, v), 0.05),
          this.num('H×', () => l.sy || 1, v => l.sy = Math.max(0.02, v), 0.05)
        ]),
        U.el('div', { class: 'btn-row' }, [
          U.el('button', { class: 'btn sm', text: 'Flip ↔', onclick: () => Store.act(() => { l.flipX = !l.flipX; }) }),
          U.el('button', { class: 'btn sm', text: 'Flip ↕', onclick: () => Store.act(() => { l.flipY = !l.flipY; }) }),
          U.el('button', { class: 'btn sm', text: 'Reset', title: 'Reset rotation and stretch', onclick: () => Store.act(() => { l.rotation = 0; l.sx = 1; l.sy = 1; l.flipX = false; l.flipY = false; }) })
        ])
      ]));

      root.appendChild(this.fxSection([l]));
      root.appendChild(this.alignSection([l]));

      root.appendChild(this.section('Stack', [
        U.el('div', { class: 'btn-row' }, [
          U.el('button', { class: 'btn sm', text: 'To front', onclick: () => Store.toFrontBack([l.id], true) }),
          U.el('button', { class: 'btn sm', text: 'To back', onclick: () => Store.toFrontBack([l.id], false) })
        ])
      ]));
    },

    refresh() {
      const sel = Store.selected();
      if (!sel.length) { if (this.bound.length) this.build(); return; }
      this.bound.forEach(b => {
        if (document.activeElement === b.node) return;
        try { b.apply(); } catch (e) { /* layer went away */ }
      });
    }
  };

  Inspector.FONTS = FONTS;
  global.Inspector = Inspector;
})(window);
