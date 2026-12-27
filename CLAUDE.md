# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Emojicat — a browser app for building characters and word art by stacking emoji, text
and images on a canvas. See [README.md](README.md) for the user-facing feature tour and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how to extend it.

## The constraint that shapes everything

**It must work by double-clicking `index.html` — `file://`, offline, no build step, no
dependencies.** Every design decision follows from this:

- **No ES modules.** `file://` blocks them. Each file is an IIFE that hangs one global
  off `window` (`U`, `Store`, `Renderer`, `Picker`, `Layers`, `Inspector`, `Dialogs`,
  `Mobile`, `App`, `EmojiRender`). Load order in `index.html` is the dependency order —
  adding a file means adding its name to the loader list at the bottom of that file.
- **No `fetch`/XHR for anything the app needs.** `file://` blocks those too. Data is
  either inlined (`js/emoji-data.js`) or read through `FileReader` from a user-picked
  file. The single exception is the update check (`App.checkForUpdate`), which runs only
  when the page is served and is allowed to fail.
- **No npm, no bundler, no framework, no tests.** Don't introduce any without asking.

## Commands

```bash
# serve for development (browser caching makes file:// iteration painful)
python3 -m http.server 8777     # .claude/launch.json runs this as the "emojicat" preview

# the only check in the repo
node --check js/app.js          # or: for f in js/*.js; do node --check "$f"; done
```

Deployment is GitHub Pages from the `main` branch root: `git push` is the deploy, and
there is no workflow file or build step to keep working.

**Bump `EMOJICAT_BUILD` in `index.html` on every deploy.** It is the one build stamp:
`index.html` writes the stylesheet and script tags with `?v=<stamp>`, so a new stamp is a
new URL for every asset, and `App.BUILD` shows it in the phone menu. Pages lets browsers
reuse files for ten minutes and a Home Screen install resumes from memory, so without a
new stamp phones keep running the old build; with one, the running app notices (on launch
and on returning to the front), then reloads itself or offers to.

Caching bites hard while iterating — a plain reload often serves stale JS/CSS. Hard
reload, or append a query string. **Always verify changes in a real browser**: there is
no test suite, and most of the logic is canvas geometry and pointer gestures that only
fail visually.

## Architecture

`Store` owns the document and broadcasts; everything else listens and redraws. There is
no framework and no two-way binding — panels rebuild themselves from `Store` on events.

| File | Role |
| --- | --- |
| `js/store.js` | Document model, selection, undo/redo, localStorage persistence, the event bus |
| `js/renderer.js` | All canvas painting, the effects pipeline, geometry, hit-testing, PNG export |
| `js/app.js` | Pointer gestures (move/scale/rotate/marquee/pinch), keyboard, toolbar, image intake |
| `js/emoji-render.js` | The only code that knows *how* an emoji becomes pixels |
| `js/picker.js` · `js/layers.js` · `js/inspector.js` · `js/dialogs.js` | The four UI surfaces |
| `js/mobile.js` | The phone editing screen: floating controls, bottom sheets, full-screen text entry, the bin |
| `js/emoji-data.js` | Generated: 1,898 emoji with CLDR names, groups, skin-tone flags |

### Things that are easy to get wrong

**1. `changed()` vs `touched()`.** `Store.changed()` rebuilds the layers panel and the
inspector; `Store.touched()` only repaints. Call `touched()` inside a drag — calling
`changed()` per pointermove destroys the DOM the user is dragging. Gestures snapshot
history once with `Store.beginAct()` and commit with `Store.endAct()`; one-shot edits
use `Store.act(fn)`.

**2. Two coordinate spaces.** Doc px (the canvas's own units, what layers store) and
screen px (CSS px, what pointer events give). `Renderer.toDoc(clientX, clientY)` is the
only correct bridge. Handle hit-testing happens in *screen* space so handles stay the
same size at any zoom.

**3. `size` means something different per layer type.** Emoji and text: font pixels.
Image: width in doc px, with height derived from `iw`/`ih`. `Renderer.localBox(l)`
normalises this — use it rather than reading `size` directly.

**4. A Home Screen install is not just a narrow browser.** iOS gives it a layout
viewport one top-inset shorter than the screen (812pt on an 874pt iPhone), anchored at
y=0, and clips painting to it — `innerHeight`, `100dvh`, `100svh`, `100%` and
`-webkit-fill-available` all report 812, and only `100lvh` sees the real 874. Sizing the
shell taller does not help, because the overflow is not painted. So the mobile shell is
one flex column pinned with `position:fixed; inset:0` and **no** height, and
`App.measureSafeArea()` works out how much of `env(safe-area-inset-bottom)` actually
falls inside the viewport and publishes it as `--sab` for the bottom controls, sheets
and toasts. Test layout changes in a real Home Screen install, not just a narrow browser
window — they behave differently.

**5. The mobile media query is duplicated.** `@media (max-width:820px),(pointer:coarse)
and (max-width:900px)` appears in `css/style.css` (three times) and as `MQ` in
`js/mobile.js`. Change them all together or the layout and `Mobile.on` disagree.

**6. The phone screen is a second front end over the same panels.** Below the breakpoint
the top bar and zoom bar are hidden and `#phoneUi` floats over a full-bleed canvas, after
the YouTube Shorts editor. Its buttons carry `data-sheet` (open a panel as a bottom sheet)
or `data-act` (handled in `Mobile.act`), and most just click the real desktop button, so
a new toolbar action needs wiring in one place plus an entry in the menu or the rail. A
closed sheet waits just below the screen, so anything that paints outside its box (a
shadow, an outline) shows over the bottom buttons.

**7. A move gesture takes no history until the pointer has really moved.** `startMove`
calls `Store.beginAct()` on the first four pixels of travel, so a tap selects without
leaving an undo step, and on a phone a tap on an already-selected text opens it for
editing. Dropping a layer on the bin calls `Store.cancelAct()` and then removes it, so
one undo brings it back where it was picked up.

**8. The selection frame is not the same for a finger and a mouse.** `Renderer.touchMode`
follows the pointer in use. With a finger, `Renderer.frame()` pushes the frame out from
the artwork and keeps it above a minimum size, `handlePoints()` leaves out the four side
handles, and a touch inside the artwork's own box always starts a move, never a
transform (`Renderer.inSelection`). Read handle positions from `handlePoints()`; do not
derive them from `corners()`, which is the artwork's box, not the frame's.

### Emoji come from a bundled image pack

`assets/emoji/` holds Noto Color Emoji as 4,012 SVGs (51 MB): the flat Android set, so
characters look the same on every device. `EmojiRender.mode` is `'image'` (the pack) or
`'native'` (system font); `EmojiRender.defaultMode()` picks the pack when the page is
served and the system font on `file://`, and a saved preference overrides both.

- **Every surface must go through `EmojiRender`.** `draw()` for canvases, `node(ch)` for
  DOM. A bare emoji in a text node shows Apple's drawing on an iPhone next to Noto on
  the canvas. Chrome icons use `data-emo` and `App.paintChrome()`.
- **Canvas tainting.** PNG export reads pixels back, so anything drawn must be
  same-origin. Served pack images and data-URL imports are fine; pack images loaded over
  `file://` taint the canvas and break export, which is the reason for the `file://`
  default above.
- **SVGs are drawn through a bitmap cache** (`raster()` in `js/emoji-render.js`), sized
  from the context's current transform and bounded by a pixel budget that is smaller on
  phones. Drawing the SVG element directly re-renders its paths on every frame.
- **Text layers are laid out by grapheme** (`U.graphemes`, `Renderer.layoutLine`), with
  emoji set as one-em pictures. Splitting text by code point breaks flags, families and
  skin tones apart.
- **Face parts are text, not emoji.** The `sym` tab of the picker (`SYMBOLS` in
  `js/picker.js`) offers plain Unicode symbols for eyes, brows and mouths; they are
  added by `App.addSymbol` as one-character text layers in `Picker.SYMBOL_FONT`. They
  are drawn by the system's fonts, so the list is limited to glyphs every platform
  carries, `Picker.drawable()` hides any a device lacks, and characters that also have
  an emoji drawing carry U+FE0E to ask for the text one. A text layer's `thick` is extra
  weight in its own colour, as a fraction of `size`, because those fonts have no bold.
- File names are `emoji_u<hex>_<hex>.svg`: at least four hex digits, U+FE0F dropped.
  `assets/emoji/README.txt` records the upstream commit; the only change to the files is
  an explicit `width`/`height` on each root element, which Firefox needs to draw an SVG
  to a canvas.

## Conventions

- British spelling in user-visible strings ("colour", "centre").
- Comments explain *why*, not *what*; most functions have none, the non-obvious ones have
  a short block above them.
- 2-space indent, single quotes, semicolons.
- No emoji in code comments or commit messages (they are the subject matter, not decoration).

## Regenerating the emoji dataset

`js/emoji-data.js` is generated from the Unicode emoji test file — fully-qualified
sequences only, skin-tone variants collapsed into their base and flagged. The generator
is not checked in; it parses `https://unicode.org/Public/emoji/<ver>/emoji-test.txt` into
`{groups, subgroups, emoji: [char, name, groupIdx, subgroupIdx, toneable?]}`. Only
regenerate when moving to a newer Unicode version.
