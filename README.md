# Emojicat

A local, offline emoji character builder. Stack, scale, rotate and layer emoji on a
canvas to build characters, creatures and word art — the same thing people do by hand
in video editors, but with real layers, snapping and undo.

**No server, no build step, no dependencies.** Double-click `index.html`, or use the
hosted copy: **<https://erkiniy.github.io/emojicat/>**

Hosting it is also the one way to use a Google/Android emoji pack with PNG export
intact — see [Using Google (Android) emoji later](#using-google-android-emoji-later).

```
index.html          markup + panel layout
css/style.css       all styling
js/emoji-data.js    1,898 emoji with CLDR names, groups and skin-tone flags
js/util.js          DOM helpers, image import, storage with a memory fallback, toasts
js/emoji-render.js  the emoji back-end (system font today, image pack tomorrow)
js/store.js         document model, selection, undo/redo, save/load
js/renderer.js      canvas painting, effects pipeline, geometry, hit-testing, export
js/picker.js        searchable emoji picker, skin tones, recents, drag-to-place
js/layers.js        layers panel: order, groups, visibility, locks, rename
js/inspector.js     properties for the current selection
js/dialogs.js       canvas setup, emoji set, word art, open/save, export
js/mobile.js        phone and tablet layout: bottom sheets and the tab bar
js/app.js           canvas interaction, keyboard, toolbar wiring
```

Working on the code? [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the data flow
and where to add things; [CLAUDE.md](CLAUDE.md) holds the ground rules.

## Building things

**Pick an emoji** from the left panel — click to drop it in the middle of the canvas,
or drag it to the exact spot you want. Search by name (`star`, `cat face`, `yellow
square`), browse by category, or reuse what you just used from the Recent tab. The ✋
button sets a default skin tone for the emoji that support one.

**Shape it on canvas.** A selected layer gets a frame with eight handles and a rotate
stalk:

| Gesture | What it does |
| --- | --- |
| Drag the layer | Move it (hold <kbd>Shift</kbd> to keep one axis) |
| Drag a corner | Scale, keeping proportions (<kbd>Shift</kbd> to stretch freely) |
| Drag a side | Squash or stretch one axis |
| Drag the stalk | Rotate (<kbd>Shift</kbd> snaps to 15°) |
| <kbd>⌥</kbd> drag | Duplicate and drag the copy |
| Drag empty canvas | Marquee-select several layers |
| <kbd>Shift</kbd> click | Add to / remove from the selection |

On a touch screen these become taps and pinches — see *On a phone or tablet* below.

Selections of several layers move, scale and rotate as one unit, around their shared
bounding box.

**Snapping** lines up a layer's edges and centre with the canvas edges, the canvas
centre, and the centre of every other layer. Blue guides show what it caught. Hold
<kbd>⌘</kbd> while dragging to ignore it, or switch *Snap* off in the canvas bar.

**Layers** are listed front-to-back on the right. Drag rows to restack, double-click a
name to rename, and use the eye and padlock to hide or freeze a layer. Select two or
more and press <kbd>G</kbd> to group them — a group moves, scales and rotates as one,
and clicking any of its members on the canvas selects the whole thing (hold <kbd>⌥</kbd>
to reach a single member inside a group).

## On a phone or tablet

The same file. Open it in a mobile browser and the layout folds into a canvas that owns
the screen, with the three panels as bottom sheets driven by a tab bar: **Emoji**,
**Layers**, **Style** and **More** (everything from the desktop toolbar — add text, word
art, canvas, emoji set, undo/redo, open, save, export, snap and guides).

| Gesture | What it does |
| --- | --- |
| Tap a layer | Select it |
| Drag | Move it |
| Pinch **on the selection** | Scale and turn it |
| Pinch **anywhere else** | Zoom the canvas around your fingers |
| One finger on empty canvas | Pan the view |
| Tap an emoji in the picker | Drop it into the visible part of the canvas |
| Hold an emoji, then drag | Place it exactly where you let go — even with the sheet open |
| More ▸ Image… | Pick a photo or take one with the camera |
| Drag a sheet's handle down | Close it |

Handles are drawn and hit-tested larger once you touch the screen, so corners and the
rotate stalk stay grabbable. Opening a sheet lifts the artboard so your character stays
in view above it. For selecting several layers without a keyboard, the ⊕ button in the
Layers sheet makes taps add to the selection instead of replacing it.

Layout thresholds: sheets below 820px wide, or on any touch device up to 900px. A tablet
in landscape keeps the three-column desktop layout but with touch-sized controls. The
page itself does not pinch-zoom — that gesture belongs to the canvas.

**Add it to your Home Screen** (Share ▸ Add to Home Screen) and it runs without browser
chrome, with its own icon. That mode has a quirk worth knowing about if you ever touch
the layout: iOS hands a Home Screen install a layout viewport one top-inset *shorter*
than the screen — 812pt on an 874pt iPhone — while still anchoring it at the top, and it
clips painting to that box. So the bottom strip can only ever show the body background,
and padding the tab bar by the full home-indicator inset on top of that leaves a visible
dead band. `App.measureSafeArea()` subtracts the unreachable part and publishes the
remainder as `--sab`.

## Pictures

`Image…` in the toolbar (or in the **More** sheet on a phone, where it opens your photo
library or the camera) imports a picture and asks what to do with it:

- **Add as layer** — it behaves like any other layer. Move, scale, rotate, flip,
  restack, group it with emoji, and apply the full Effects section: tint it, give it a
  sticker outline, drop a shadow, blur it, change the blend mode.
- **Set as background** — it sits behind everything and is not selectable, so it never
  gets in the way while you build on top of it.

You can also **drag an image file onto the canvas** or **paste one** (⌘V) — both drop it
straight in as a layer at the point you chose.

The picture inspector adds *Fill canvas*, *Actual size*, *Replace…* and *To background*,
which demotes the selected layer into the canvas background in one click. Background
settings live in `Canvas…`: choose the picture, then **cover**, **contain**, **stretch**
or **tile**, with an opacity slider for fading it back behind your characters.

Pictures are stored inside the project itself, so a `.emojicat.json` stays one
self-contained file you can move between machines. To keep that practical, imports are
capped at 2048px on the longest side and re-encoded — JPEG when the picture is opaque,
PNG when it has transparency. A 1200×800 screenshot typically lands around 25 KB. If you
add enough photos to fill the browser's storage quota, autosave says so and points you at
**Open ▸ Export file**.

## Effects

Every layer — emoji or text — has an **Effects** section in the inspector. Nine presets
cover the looks these characters are usually built from:

| | |
| --- | --- |
| **Sticker** | White cut-out border and a soft shadow |
| **Glow** | Warm halo behind the shape |
| **Neon** | Coloured edge plus matching glow |
| **Noir** | Black and white, punchy |
| **Ghost** | Pale, blurred, semi-transparent |
| **Shadow** | Flat silhouette in one colour |
| **Candy** | Hue-shifted and saturated |
| **Emboss** | Lifted off the page |
| **None** | Clears everything |

A preset is only a starting point — every control underneath is independent:

- **Tint** recolours the emoji. At a low amount it shifts the colour while keeping the
  shading; at 100% it becomes a flat silhouette. This is how one 🟩 becomes any green
  you like — or any other colour.
- **Outline** draws a sticker border around the shape in any colour and width.
- **Shadow** is a real drop shadow with blur, colour and offset — set the offset to zero
  and the colour bright for a glow.
- **Hue, Saturate, Bright, Contrast, Blur**, plus **B&W** and **Invert** toggles.
- **Blend** mixes the layer with everything underneath: multiply, screen, overlay,
  dodge, difference, hue, luminosity and the rest.

Select several layers and the whole section applies to all of them at once. Layers
carrying effects are marked ✨ in the layers list, and *Clear* strips them. Effects are
drawn into the PNG export at full resolution, so a sticker border stays crisp at 4×.

## Letters

Two different things, because they are useful for different jobs:

**Text layers** (`Add text`, or <kbd>T</kbd>) are real text — a font, colour, a thick
outline and tracking — for captions, names and the kind of chunky title text that goes
over a character. Shadows and glows come from the Effects section, same as for emoji. They transform exactly like emoji layers.

**Emoji word art** (`Word art…`) builds letters *out of* emoji. Type a word, pick a
font and the emoji to build it from, and it is rasterised into a grid: density sets how
many emoji wide the word is, overlap sets how tightly they pack, threshold decides how
much of a cell must be covered before an emoji lands there, and jitter rotates each one
a little so it looks hand-placed. The preview is drawn with the real renderer, so what
you see is what lands. The result arrives as one group of ordinary emoji layers, so you
can recolour a letter by swapping individual tiles, or ungroup and scatter them.

## Saving and exporting

`Save` keeps the project in the browser's local storage, and whatever you have open is
autosaved and restored next time. `Open` lists saved projects and can **Export file** a
`.emojicat.json` you can keep, move between machines or re-import.

`Export PNG` renders at 1×–4× the canvas size, with an optional transparent background,
and can copy the image straight to the clipboard instead of downloading.

> Safari refuses local storage for pages opened directly from disk in some
> configurations. Emojicat detects that, keeps working for the session, and tells you to
> use **Export file** instead of **Save**.

## Keyboard

| | |
| --- | --- |
| <kbd>⌘Z</kbd> / <kbd>⇧⌘Z</kbd> | Undo / redo |
| <kbd>⌘D</kbd> | Duplicate |
| <kbd>⌘A</kbd> | Select all |
| <kbd>⌫</kbd> | Delete |
| <kbd>←↑→↓</kbd> | Nudge 1px (<kbd>Shift</kbd> for 10) |
| <kbd>[</kbd> <kbd>]</kbd> | Send backward / bring forward |
| <kbd>G</kbd> / <kbd>⇧G</kbd> | Group / ungroup |
| <kbd>T</kbd> | Add a text layer |
| <kbd>⌘S</kbd> | Save |
| <kbd>⇧⌘E</kbd> | Export PNG |
| <kbd>⌘0</kbd> / <kbd>⌘±</kbd> | Fit / zoom (or <kbd>⌘</kbd>-scroll) |
| <kbd>Esc</kbd> | Deselect, or close a dialog |

## Using Google (Android) emoji later

Emoji are drawn through one small back-end in `js/emoji-render.js`, and a layer only
ever stores the emoji character itself — never a font or a file path. Switching the set
re-draws everything and changes nothing in your document.

1. Download the `svg/` folder from
   [googlefonts/noto-emoji](https://github.com/googlefonts/noto-emoji) — files are named
   `emoji_u1f600.svg`, `emoji_u1f468_200d_1f469_200d_1f466.svg`.
2. Drop them into `assets/emoji/`.
3. Open **Emoji set…**, choose *Image pack*, press **Test for 😀** to confirm the path,
   and apply.

Anything missing from the pack quietly falls back to the system font, so a partial pack
is fine. The folder, file prefix and `.svg`/`.png` extension are all configurable in that
dialog, so other packs (Twemoji, Fluent, OpenMoji) work by changing the pattern.

One caveat: browsers treat images loaded over `file://` as cross-origin, which taints the
canvas and can block PNG export. Everything else keeps working. If you use an image pack
and want exports, serve the folder instead of opening the file directly:

```bash
python3 -m http.server 8777
```

then visit `http://localhost:8777/`. (`.claude/launch.json` sets this up as a preview
server for Claude Code.) The system-emoji default has no such restriction — export works
straight from `file://`.

## Deploying

The live copy is served by GitHub Pages straight from the `main` branch, so **every push
to `main` redeploys it** — no workflow file, no build step, nothing to configure:

```bash
git push
```

A deploy takes under a minute; `gh api repos/erkiniy/emojicat/pages/builds/latest` shows
its state. `.nojekyll` at the repo root tells Pages to serve the files as they are
instead of running Jekyll over them.

## Data

Emoji names, groups and ordering come from the Unicode Emoji 15.1 test data
(`emoji-test.txt`, © Unicode, Inc.), reduced to fully-qualified sequences with skin-tone
variants collapsed into their base emoji. 1,898 emoji in 9 groups and 99 subgroups.
