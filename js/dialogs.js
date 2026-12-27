/*
 * Modal dialogs: canvas setup, emoji back-end, word art (emoji mosaic),
 * open/save projects and PNG export.
 */
(function (global) {
  'use strict';

  const root = () => U.$('#modalRoot');

  const Modal = {
    open(title, bodyNode, footNodes) {
      U.$('#modalTitle').textContent = title;
      const body = U.$('#modalBody');
      body.innerHTML = '';
      body.appendChild(bodyNode);
      const foot = U.$('#modalFoot');
      foot.innerHTML = '';
      (footNodes || []).forEach(n => foot.appendChild(n));
      root().hidden = false;
      const first = body.querySelector('input,textarea,select');
      if (first) setTimeout(() => first.focus(), 30);
    },
    close() { root().hidden = true; },
    btn(text, cls, fn) { return U.el('button', { class: 'btn ' + (cls || ''), text: text, onclick: fn }); }
  };

  document.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) Modal.close();
  });

  /* ─────────────────────────── pictures ─────────────────────────── */
  function prettySize(dataUrl) {
    const bytes = Math.round((dataUrl.length - (dataUrl.indexOf(',') + 1)) * 0.75);
    return bytes > 999999 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.round(bytes / 1024) + ' KB';
  }

  function imageDialog(res) {
    const body = U.el('div', {}, [
      U.el('img', { class: 'img-preview', src: res.src, alt: '' }),
      U.el('p', { class: 'img-meta', text: res.w + ' × ' + res.h + ' · ' + prettySize(res.src) }),
      U.el('p', {
        class: 'note',
        text: 'As a layer it behaves like any other: move, scale, rotate, restack and style it. ' +
          'As the background it sits behind everything and is not selectable.'
      })
    ]);
    Modal.open('Add “' + res.name + '”', body, [
      Modal.btn('Cancel', '', Modal.close),
      Modal.btn('Set as background', '', () => { App.setBackgroundImage(res); Modal.close(); }),
      Modal.btn('Add as layer', 'primary', () => { App.addImageLayer(res, null); Modal.close(); })
    ]);
  }

  /* ─────────────────────────── canvas ─────────────────────────── */
  const PRESETS = [
    [900, 900, 'Square'], [1080, 1080, 'Post'], [1080, 1920, 'Story'],
    [1200, 630, 'Banner'], [1400, 900, 'Wide'], [600, 800, 'Portrait']
  ];

  function canvasDialog() {
    const d = Store.doc;
    const w = U.el('input', { type: 'number', value: d.width, min: 64, max: 6000 });
    const h = U.el('input', { type: 'number', value: d.height, min: 64, max: 6000 });
    const colorIn = U.el('input', { type: 'color', value: d.bg.color || '#11141a' });
    const modeSel = U.el('select', {}, [
      U.el('option', { value: 'solid', text: 'Solid colour', selected: d.bg.mode === 'solid' }),
      U.el('option', { value: 'transparent', text: 'Transparent', selected: d.bg.mode === 'transparent' }),
      U.el('option', { value: 'image', text: 'Image', selected: d.bg.mode === 'image' })
    ]);

    const fitSel = U.el('select', {}, [
      ['cover', 'Cover — fill, crop the overflow'],
      ['contain', 'Contain — fit the whole picture'],
      ['stretch', 'Stretch to the canvas'],
      ['tile', 'Tile']
    ].map(f => U.el('option', { value: f[0], text: f[1], selected: (d.bg.fit || 'cover') === f[0] })));

    const opacityIn = U.el('input', {
      type: 'range', min: 0, max: 1, step: 0.01,
      value: d.bg.imageOpacity == null ? 1 : d.bg.imageOpacity
    });

    const thumb = U.el('div', { class: 'insp-thumb' });
    if (d.bg.image) thumb.style.backgroundImage = 'url("' + d.bg.image + '")';
    else thumb.appendChild(U.el('p', { class: 'img-meta', style: { paddingTop: '32px' }, text: 'No background image yet' }));

    const pick = U.el('div', { class: 'btn-row' }, [
      Modal.btn(d.bg.image ? 'Replace image…' : 'Choose image…', 'sm', () => {
        App.imageMode = 'background';
        Modal.close();
        U.$('#imgInput').click();
      }),
      d.bg.image ? Modal.btn('Remove image', 'sm danger', () => {
        Store.act(() => { Store.doc.bg.image = null; Store.doc.bg.mode = 'solid'; });
        Modal.close();
        U.toast('Background image removed');
      }) : null
    ].filter(Boolean));

    const imgRows = U.el('div', {}, [
      thumb, pick,
      U.el('div', { class: 'field', style: { marginTop: '8px' } }, [U.el('label', { text: 'Fit' }), U.el('div', { class: 'grow' }, fitSel)]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Opacity' }), U.el('div', { class: 'grow' }, opacityIn)])
    ]);
    const syncMode = () => { imgRows.style.display = modeSel.value === 'image' ? '' : 'none'; };
    modeSel.addEventListener('change', syncMode);

    const body = U.el('div', {}, [
      U.el('div', { class: 'preset-grid' }, PRESETS.map(p => U.el('button', {
        class: 'btn', onclick: () => { w.value = p[0]; h.value = p[1]; }
      }, [document.createTextNode(p[2]), U.el('small', { text: p[0] + '×' + p[1] })]))),
      U.el('div', { class: 'field', style: { marginTop: '14px' } }, [
        U.el('label', { text: 'Width' }), U.el('div', { class: 'grow' }, w)
      ]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Height' }), U.el('div', { class: 'grow' }, h)]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Background' }), U.el('div', { class: 'grow' }, modeSel)]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Colour' }), U.el('div', { class: 'grow' }, colorIn)]),
      imgRows,
      U.el('p', { class: 'note', text: 'Changing the canvas size keeps every layer where it is — nothing is scaled or cropped.' })
    ]);

    syncMode();
    Modal.open('Canvas', body, [
      Modal.btn('Cancel', '', Modal.close),
      Modal.btn('Apply', 'primary', () => {
        Store.act(() => {
          Store.doc.width = U.clamp(parseInt(w.value, 10) || 900, 64, 6000);
          Store.doc.height = U.clamp(parseInt(h.value, 10) || 900, 64, 6000);
          Store.doc.bg = Object.assign({}, Store.doc.bg, {
            mode: modeSel.value,
            color: colorIn.value,
            fit: fitSel.value,
            imageOpacity: parseFloat(opacityIn.value)
          });
        });
        Renderer.resize();
        Renderer.paint();
        Modal.close();
      })
    ]);
  }

  /* ─────────────────────────── emoji back-end ─────────────────────────── */
  function emojiSetDialog() {
    const p = EmojiRender.pack;
    const modeSel = U.el('select', {}, [
      U.el('option', { value: 'image', text: 'Android (Noto)', selected: EmojiRender.mode === 'image' }),
      U.el('option', { value: 'native', text: 'This device\u2019s own emoji', selected: EmojiRender.mode === 'native' })
    ]);

    /* the same handful of emoji in both sets, so the difference is visible before applying */
    const SAMPLE = ['\u2764\uFE0F', '\u{1F49C}', '\u{1F7E8}', '\u2B50', '\u{1F33B}', '\u{1F431}', '\u{1F440}', '\u{1F952}'];
    const strip = (label, make) => U.el('div', { class: 'set-row' }, [
      U.el('span', { class: 'set-label', text: label }),
      U.el('span', { class: 'set-emoji' }, SAMPLE.map(make))
    ]);
    const was = EmojiRender.mode;
    EmojiRender.mode = 'image';
    const android = strip('Android', ch => EmojiRender.node(ch));
    EmojiRender.mode = was;
    const device = strip('This device', ch => U.el('span', { text: ch }));

    const dir = U.el('input', { type: 'text', value: p.dir });
    const prefix = U.el('input', { type: 'text', value: p.prefix });
    const ext = U.el('select', {}, ['svg', 'png'].map(x => U.el('option', { value: x, text: '.' + x, selected: p.ext === x })));
    const probe = U.el('div', { class: 'note', text: '' });

    const body = U.el('div', {}, [
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Emoji set' }), U.el('div', { class: 'grow' }, modeSel)]),
      android, device,
      U.el('p', {
        class: 'note',
        text: 'The Android set is the flat Noto Color Emoji, drawn the same on every phone and computer. ' +
          'Your documents only store the emoji themselves, so switching sets redraws everything and changes nothing.'
      }),
      location.protocol === 'file:' ? U.el('p', {
        class: 'note',
        text: 'You opened this page straight from disk. Browsers will not let a page read back images it loaded that way, ' +
          'so PNG export is blocked while the Android set is on. Use the hosted copy, or serve the folder ' +
          '(python3 -m http.server), to export with it.'
      }) : null,
      U.el('details', { class: 'set-more' }, [
        U.el('summary', { text: 'Use a different image pack' }),
        U.el('div', { class: 'field' }, [U.el('label', { text: 'Folder' }), U.el('div', { class: 'grow' }, dir)]),
        U.el('div', { class: 'field' }, [U.el('label', { text: 'File prefix' }), U.el('div', { class: 'grow' }, prefix)]),
        U.el('div', { class: 'field' }, [U.el('label', { text: 'Format' }), U.el('div', { class: 'grow' }, ext)]),
        U.el('div', { class: 'btn-row' }, [
          Modal.btn('Test the path', 'sm', () => {
            const url = dir.value + prefix.value + '1f600.' + ext.value;
            const img = new Image();
            img.onload = () => { probe.textContent = '\u2713 found ' + url; };
            img.onerror = () => { probe.textContent = '\u2717 not found: ' + url; };
            img.src = url;
            probe.textContent = 'checking ' + url + ' \u2026';
          })
        ]),
        probe
      ])
    ]);

    Modal.open('Emoji set', body, [
      Modal.btn('Cancel', '', Modal.close),
      Modal.btn('Apply', 'primary', () => {
        EmojiRender.setPack({ dir: dir.value, prefix: prefix.value, ext: ext.value });
        EmojiRender.setMode(modeSel.value);
        Store.setPref('emojiMode', modeSel.value);
        Store.setPref('emojiPack', { dir: dir.value, prefix: prefix.value, ext: ext.value });
        /* every surface that shows an emoji is rebuilt in the new set */
        App.paintChrome();
        Picker.buildTabs();
        Picker.paintTones();
        Picker.render();
        Store.changed();
        Inspector.build();
        Modal.close();
        U.toast('Emoji set: ' + (modeSel.value === 'image' ? 'Android' : 'this device'));
      })
    ]);
  }

  /* ─────────────────────────── word art ─────────────────────────── */
  function mosaic(opts) {
    const fontSize = 220;
    const pad = 20;
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const font = (opts.bold ? '700 ' : '400 ') + fontSize + 'px ' + opts.font;
    ctx.font = font;

    const lines = opts.text.split('\n');
    let wMax = 0;
    lines.forEach(l => { wMax = Math.max(wMax, ctx.measureText(l).width); });
    const lh = fontSize * 1.08;
    c.width = Math.max(8, Math.ceil(wMax + pad * 2));
    c.height = Math.ceil(lines.length * lh + pad * 2);

    const g = c.getContext('2d');
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    lines.forEach((line, i) => g.fillText(line, c.width / 2, pad + lh * (i + 0.5)));

    const img = g.getImageData(0, 0, c.width, c.height).data;

    /* crop to the ink so the grid has no dead rows around the letters */
    let minX = c.width, minY = c.height, maxX = -1, maxY = -1;
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        if (img[(y * c.width + x) * 4 + 3] > 120) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return { grid: [[]], cols: 0, rows: 0 };
    const inkW = maxX - minX + 1, inkH = maxY - minY + 1;

    const cols = Math.max(2, opts.density);
    const cell = inkW / cols;
    const rows = Math.max(1, Math.round(inkH / cell));

    const grid = [];
    const S = 4;                       // sub-samples per axis
    for (let r = 0; r < rows; r++) {
      const line = [];
      for (let q = 0; q < cols; q++) {
        let hitCount = 0;
        for (let sy = 0; sy < S; sy++) {
          for (let sx = 0; sx < S; sx++) {
            const x = Math.floor(minX + (q + (sx + 0.5) / S) * cell);
            const y = Math.floor(minY + (r + (sy + 0.5) / S) * (inkH / rows));
            if (x < 0 || y < 0 || x >= c.width || y >= c.height) continue;
            if (img[(y * c.width + x) * 4 + 3] > 120) hitCount++;
          }
        }
        line.push(hitCount / (S * S) >= opts.threshold);
      }
      grid.push(line);
    }
    return { grid: grid, cols: cols, rows: rows };
  }

  function wordartDialog() {
    const prefs = Store.prefs();
    const text = U.el('input', { type: 'text', value: prefs.waText || 'HI' });
    const palette = U.el('input', { type: 'text', value: prefs.waPalette || '🟨⭐️' });
    const fontSel = U.el('select', {}, Inspector.FONTS.map(f =>
      U.el('option', { value: f[0], text: f[1], selected: f[0] === (prefs.waFont || Inspector.FONTS[0][0]) })));
    const density = U.el('input', { type: 'range', min: 6, max: 60, step: 1, value: prefs.waDensity || 18 });
    let densityTouched = false;
    density.addEventListener('pointerdown', () => { densityTouched = true; });
    const overlap = U.el('input', { type: 'range', min: 80, max: 170, step: 5, value: prefs.waOverlap || 115 });
    const thresh = U.el('input', { type: 'range', min: 5, max: 90, step: 5, value: prefs.waThreshold || 35 });
    const jitter = U.el('input', { type: 'range', min: 0, max: 40, step: 1, value: prefs.waJitter || 0 });
    const mode = U.el('select', {}, [
      U.el('option', { value: 'cycle', text: 'Cycle through palette' }),
      U.el('option', { value: 'random', text: 'Random from palette' }),
      U.el('option', { value: 'rows', text: 'One emoji per row' })
    ]);
    const pre = U.el('canvas', { class: 'wa-canvas' });
    const count = U.el('div', { class: 'note' });

    const quick = U.el('div', { class: 'btn-row' },
      ['🟨', '⭐️', '🟩', '🟦', '🟥', '⬛️', '⬜️', '🔥', '💜', '🌻', '🐾', '💎'].map(ch =>
        U.el('button', { class: 'btn sm', onclick: () => { palette.value += ch; update(); } }, EmojiRender.node(ch))));

    const chars = () => {
      const segs = U.graphemes(palette.value).filter(g => g.trim());
      return segs.length ? segs : ['\u{1F7E8}'];
    };

    let last = null;
    function update() {
      const opts = {
        text: text.value.toUpperCase() === text.value ? text.value : text.value,
        font: fontSel.value,
        bold: true,
        density: +density.value,
        threshold: (+thresh.value) / 100
      };
      if (!opts.text.trim()) { pre.width = pre.width; count.textContent = 'Type something first.'; last = null; return; }
      last = mosaic(opts);
      const pal = chars();

      /* live preview, drawn exactly the way the canvas will draw it */
      const maxW = 430, maxH = 190;
      const cell = Math.min(maxW / last.cols, maxH / last.rows);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      pre.width = Math.round(last.cols * cell * dpr);
      pre.height = Math.round(last.rows * cell * dpr);
      pre.style.width = Math.round(last.cols * cell) + 'px';
      pre.style.height = Math.round(last.rows * cell) + 'px';
      const g = pre.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, pre.width, pre.height);

      let n = 0, i = 0;
      const size = cell * (+overlap.value / 100);
      last.grid.forEach((row, r) => {
        row.forEach((on, q) => {
          if (!on) return;
          const ch = pal[mode.value === 'rows' ? r % pal.length : i % pal.length];
          g.save();
          g.translate((q + 0.5) * cell, (r + 0.5) * cell);
          EmojiRender.draw(g, ch, size);
          g.restore();
          n++; i++;
        });
      });
      count.textContent = n + ' emoji · ' + last.cols + '×' + last.rows + ' grid';
    }

    text.addEventListener('input', () => {
      if (densityTouched) return;
      const longest = text.value.split('\n').reduce((m, l) => Math.max(m, l.length), 1);
      density.value = U.clamp(Math.round(longest * 5 + 5), 10, 46);
    });
    [text, palette, density, overlap, thresh, jitter].forEach(n => n.addEventListener('input', update));
    [fontSel, mode].forEach(n => n.addEventListener('change', update));

    const body = U.el('div', {}, [
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Word' }), U.el('div', { class: 'grow' }, text)]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Font' }), U.el('div', { class: 'grow' }, fontSel)]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Made of' }), U.el('div', { class: 'grow' }, palette)]),
      quick,
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Fill' }), U.el('div', { class: 'grow' }, mode)]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Density' }), U.el('div', { class: 'grow' }, density)]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Overlap' }), U.el('div', { class: 'grow' }, overlap)]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Threshold' }), U.el('div', { class: 'grow' }, thresh)]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Jitter' }), U.el('div', { class: 'grow' }, jitter)]),
      U.el('div', { class: 'wa-preview' }, pre),
      count
    ]);

    Modal.open('Emoji word art', body, [
      Modal.btn('Cancel', '', Modal.close),
      Modal.btn('Build', 'primary', () => {
        if (!last) return;
        const pal = chars();
        const d = Store.doc;
        const cellDoc = (d.width * 0.86) / last.cols;
        const totalW = last.cols * cellDoc, totalH = last.rows * cellDoc;
        const x0 = (d.width - totalW) / 2 + cellDoc / 2;
        const y0 = (d.height - totalH) / 2 + cellDoc / 2;
        const size = cellDoc * (+overlap.value / 100);
        const jit = +jitter.value;

        const layers = [];
        let i = 0;
        last.grid.forEach((row, r) => {
          row.forEach((on, q) => {
            if (!on) return;
            const ch = mode.value === 'random' ? pal[(Math.random() * pal.length) | 0]
              : mode.value === 'rows' ? pal[r % pal.length]
                : pal[i % pal.length];
            const l = Store.newEmojiLayer(ch, x0 + q * cellDoc, y0 + r * cellDoc, size);
            if (jit) l.rotation = (Math.random() * 2 - 1) * jit;
            l.name = ch;
            layers.push(l);
            i++;
          });
        });
        if (!layers.length) { U.toast('Nothing to build'); return; }
        if (layers.length > 900) { U.toast('That is ' + layers.length + ' layers — lower the density'); return; }

        const gid = U.uid('g');
        layers.forEach(l => l.groupId = gid);
        Store.act(() => {
          Store.doc.groups.push({ id: gid, name: '“' + text.value + '” word art', collapsed: true });
          Store.doc.layers.push.apply(Store.doc.layers, layers);
          Store.selection = layers.map(l => l.id);
        });
        Store.selectionChanged();

        Store.setPref('waText', text.value);
        Store.setPref('waPalette', palette.value);
        Store.setPref('waFont', fontSel.value);
        Store.setPref('waDensity', +density.value);
        Store.setPref('waOverlap', +overlap.value);
        Store.setPref('waThreshold', +thresh.value);
        Store.setPref('waJitter', +jitter.value);
        Modal.close();
        U.toast(layers.length + ' emoji placed');
      })
    ]);
    update();
  }

  /* ─────────────────────────── open / projects ─────────────────────────── */
  function openDialog() {
    const all = Store.projects();
    const ids = Object.keys(all).sort((a, b) => all[b].updated - all[a].updated);

    const list = U.el('div', { class: 'proj-list' },
      ids.length ? ids.map(id => U.el('div', {
        class: 'proj-row',
        onclick: () => { Store.openProject(id); Modal.close(); App.afterLoad(); }
      }, [
        U.el('span', { class: 'pn', text: all[id].name || 'Untitled' }),
        U.el('span', { class: 'pd', text: U.fmtDate(all[id].updated) }),
        U.el('button', {
          class: 'lbtn', text: '🗑', title: 'Delete',
          onclick: e => { e.stopPropagation(); Store.deleteProject(id); Modal.close(); openDialog(); }
        })
      ])) : [U.el('div', { class: 'layers-empty', text: 'No saved projects yet.' })]);

    const body = U.el('div', {}, [
      list,
      U.el('p', {
        class: 'note',
        text: U.storage.persistent
          ? 'Projects live in this browser’s local storage. Use “Export file” for a copy you can keep or move.'
          : 'This browser blocks local storage for files opened directly, so projects are kept only until you close the tab — use “Export file”.'
      })
    ]);

    Modal.open('Open project', body, [
      Modal.btn('Import file…', '', () => { U.$('#fileInput').click(); }),
      Modal.btn('Export file', '', () => {
        const blob = new Blob([JSON.stringify(Store.doc, null, 2)], { type: 'application/json' });
        U.download((Store.doc.name || 'emojicat') + '.emojicat.json', blob);
      }),
      Modal.btn('New blank', '', () => {
        if (Store.doc.layers.length && !confirm('Start a new empty canvas? Unsaved changes are lost.')) return;
        Store.reset(); Modal.close(); App.afterLoad();
      }),
      Modal.btn('Close', 'primary', Modal.close)
    ]);
  }

  /* ─────────────────────────── export ─────────────────────────── */
  function exportDialog() {
    const scale = U.el('select', {}, [1, 2, 3, 4].map(s =>
      U.el('option', { value: s, text: s + '× — ' + Math.round(Store.doc.width * s) + '×' + Math.round(Store.doc.height * s), selected: s === 2 })));
    const transparent = U.el('input', { type: 'checkbox' });
    if (Store.doc.bg.mode === 'transparent') transparent.checked = true;
    const name = U.el('input', { type: 'text', value: (Store.doc.name || 'emojicat').replace(/\s+/g, '-').toLowerCase() });

    const body = U.el('div', {}, [
      U.el('div', { class: 'field' }, [U.el('label', { text: 'File name' }), U.el('div', { class: 'grow' }, name)]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Size' }), U.el('div', { class: 'grow' }, scale)]),
      U.el('div', { class: 'field' }, [U.el('label', { text: 'Background' }), U.el('div', { class: 'grow' },
        U.el('label', { class: 'chk' }, [transparent, document.createTextNode(' Transparent PNG')]))])
    ]);

    const doExport = copy => {
      let canvas;
      try {
        canvas = Renderer.exportCanvas(+scale.value, transparent.checked);
      } catch (e) { U.toast('Export failed: ' + e.message); return; }

      if (copy) {
        if (!navigator.clipboard || !window.ClipboardItem) { U.toast('This browser cannot copy images'); return; }
        canvas.toBlob(b => {
          navigator.clipboard.write([new ClipboardItem({ 'image/png': b })])
            .then(() => U.toast('Copied to clipboard'))
            .catch(() => U.toast('Copy blocked by the browser'));
        });
        return;
      }
      try {
        canvas.toBlob(b => {
          U.download(name.value + '.png', b);
          U.toast('PNG exported');
        }, 'image/png');
      } catch (e) {
        U.toast('Export blocked — see “Emoji set…” about image packs on file://');
      }
      Modal.close();
    };

    Modal.open('Export PNG', body, [
      Modal.btn('Copy image', '', () => doExport(true)),
      Modal.btn('Cancel', '', Modal.close),
      Modal.btn('Download', 'primary', () => doExport(false))
    ]);
  }

  global.Dialogs = {
    Modal: Modal,
    canvas: canvasDialog,
    emojiSet: emojiSetDialog,
    wordart: wordartDialog,
    open: openDialog,
    image: imageDialog,
    export: exportDialog,
    mosaic: mosaic
  };
})(window);
