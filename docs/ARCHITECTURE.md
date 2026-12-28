# Architecture

How Emojicat is put together, and where to add things. For the ground rules (no build
step, no modules, no dependencies) see [../CLAUDE.md](../CLAUDE.md); for what the app
does, see [../README.md](../README.md).

## Data flow

```
         user gesture / UI control
                    │
                    ▼
   ┌─────────────────────────────────┐
   │  Store   doc · selection        │
   │          undo/redo · autosave   │
   └────────────────┬────────────────┘
                    │  'change'  'paint'  'select'  'history'
      ┌─────────────┼─────────────┬──────────────┐
      ▼             ▼             ▼              ▼
   Renderer      Layers       Inspector    App (toolbar state)
   (canvas)      (panel)      (panel)
```

Nothing reads from another panel; everything reads from `Store`. A panel's only job is
to render the current state and call back into `Store`.

| Event | Fired by | Means |
| --- | --- | --- |
| `change` | `Store.changed()` | Structure changed — repaint and rebuild both panels |
| `paint` | `Store.touched()` | Pixels only — repaint, touch no DOM |
| `select` | `Store.selectionChanged()` | Selection changed — rebuild the inspector |
| `history` | undo/redo/snapshot | Toolbar button enablement |

## The document

```js
doc = {
  version, name, width, height,
  bg: { mode: 'solid'|'transparent'|'image', color,
        image, imageW, imageH, fit: 'cover'|'contain'|'stretch'|'tile', imageOpacity },
  groups: [ { id, name, collapsed } ],
  layers: [ layer, … ]        // index 0 = bottom of the stack
}
```

Every layer shares `{ id, type, name, x, y, size, sx, sy, rotation, opacity,
visible, locked, flipX, flipY, groupId, fx? }` where `x`/`y` are the **centre** and
`fx` only exists once an effect is touched. Then per type:

| Type | Extra fields | `size` means |
| --- | --- | --- |
| `emoji` | `char` | font pixels |
| `text` | `text, font, weight, italic, color, thick, stroke, strokeColor, tracking, bg, bgColor, bgAlpha` | font pixels |
| `image` | `src` (data URL), `iw`, `ih` | width in doc px |

Grouped layers are kept contiguous in the array so the layers panel can render a group
as one collapsible run. Everything is JSON-serialisable: that single fact is what makes
undo (structural clone), autosave, project export and import all work the same way.

## Rendering

`Renderer.paint()` clears, draws the background, then every visible layer in array
order, then the selection overlay on a second canvas. Each layer is drawn as:

```
translate(x, y) → rotate(rotation) → scale(sx × flipX, sy × flipY) → drawArt()
```

`drawArt()` is the only type switch in the paint path. Two of the three branches
(`drawText`, `drawImage`) live next to it; the emoji branch delegates to `EmojiRender`.

`EmojiRender` draws from the bundled Noto pack by default: it loads the SVG for a
character on first use, rasterises it once at the size the current transform calls for,
and reuses that bitmap. `drawText` goes through the same door for any emoji inside a
caption, so the two never disagree about what an emoji looks like.

**Effects** take one of two paths. Colour effects (hue, saturation, brightness,
contrast, blur, grayscale, invert, drop-shadow) compose into a single `ctx.filter`
string and cost nothing extra. Tint and sticker outline need the artwork as a bitmap
first, so they render into pooled offscreen canvases: artwork → tint via `source-atop`
→ silhouette via `source-in` → a ring of silhouette copies → one filtered blit. Those
buffers are sized by `q`, the device-pixels-per-doc-pixel factor threaded through from
the caller (`zoom × dpr` on screen, the export scale on export), which is what keeps a
sticker border crisp at 400%.

`exportCanvas(scale, transparent)` replays the same `drawLayer` calls at any scale —
there is no separate export path to keep in sync.

## Gestures

`App` keeps a `pointers` map so it can tell one finger from two.

- One pointer on a layer → move; on a handle → scale or rotate; on empty canvas →
  marquee (mouse) or pan (touch).
- On a phone a move also shows the bin: `Mobile.bin()` tracks the pointer, and releasing
  over it deletes the selection. A tap that never moves opens a selected text in the
  full-screen entry (`Mobile.openText`).
- With a finger (`Renderer.touchMode`) the order changes: a touch inside the selected
  artwork's own box moves it, a handle only takes a touch outside that box, and the gap
  between a small item and its frame moves it too. The frame is drawn outside the
  artwork (`Renderer.frame`) with corner and rotate handles only.
- Two pointers → `startPinch()`. If the midpoint lands on the selection, or the first
  finger was already holding the selection, it scales and rotates the selection;
  otherwise it zooms the view around that midpoint. The gesture it replaces is ended
  with `endGesture(true)`, so an interrupted tap does not count as a tap.

All of them follow the same shape: snapshot the layers' starting values, mutate copies
on every move, `Store.touched()`, and `Store.endAct()` on release. Transform maths runs
in the layer's own rotated frame, anchored on the opposite handle, so a rotated layer
scales toward the corner you are not dragging.

## Adding things

**A new layer type.** Add a factory in `store.js`, a `localBox` branch and a `drawArt`
branch in `renderer.js`, an inspector section in `inspector.js`, and a thumbnail branch
in `layers.js`. Transform, grouping, effects, undo, export and persistence then work
without further changes.

**A new effect.** Add the field to `FX_DEFAULTS` in `store.js`. If it maps to a CSS
filter function, add a line to `Renderer.filterOf()`; if it needs the artwork as pixels,
extend `drawComposited()`. Add the control to `Inspector.fxSection()`, which drives any
number of selected layers at once.

**A new dialog.** Build the body with `U.el`, open it with `Dialogs.Modal.open(title,
body, [buttons])`, and export it on the `Dialogs` object. Dialogs become bottom sheets
on mobile for free.

**A new toolbar action.** Put the real button in `index.html` and wire it in
`App.bindToolbar()`. The phone screen (`js/mobile.js`) mirrors toolbar buttons by
clicking them: add the action to the `buildMore()` grid for the menu, or give a rail
button a `data-act` and a line in `Mobile.act()`, rather than duplicating the logic.

## Persistence

Three `localStorage` keys: `emojicat.current` (debounced autosave of the open document, written at once by
`Store.flushPending()` when the page is hidden or unloaded, so a phone that drops a
backgrounded app does not lose the last edit),
`emojicat.projects` (named saves), `emojicat.prefs` (recents, skin tone, emoji back-end,
word-art settings, collapsed sections). `U.storage` degrades to an in-memory object when
a browser blocks storage on `file://`, and reports quota failures so the UI can tell the
user to export a file instead — which matters because imported images are embedded as
data URLs and a few photos can fill the quota.
