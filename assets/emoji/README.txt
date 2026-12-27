Noto Color Emoji (flat "2D" set) — the emoji Android used from 2020 to 2026.

Source   https://github.com/googlefonts/noto-emoji  (commit 3f09871, 2026-12-15)
         2D/svg/*.svg                              3,750 emoji
         third_party/region-flags/waved-svg/*.svg  262 flags
Licence  Emoji images: Apache License 2.0 (LICENSE).
         Flag images: public domain or exempt from copyright (LICENSE-flags).
Changes  width="128" height="128" added to every root <svg> element, so that
         browsers which need an intrinsic size can draw the files to a canvas.
         Nothing else is altered.

File names are emoji_u<codepoints>.svg: lower-case hex, at least four digits,
joined by underscores, with U+FE0F left out. js/emoji-render.js builds the
same names from an emoji character.
