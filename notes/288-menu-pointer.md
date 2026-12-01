# #288: menu pointer and panel layouts (under Labs flag `menu-theme`)

## Part 1: the pointer (this PR)
- `web/img/pointer.svg`: an original pointing-hand cursor (white glove, cuff,
  closed fist, extended index finger), drawn from scratch as a few SVG shapes,
  not traced from anything. Plain shapes only: no script, no links.
- `web/js/menu-pointer.js`: while `menu-theme` is on, puts `data-pointer` on
  one `.btn` per themed panel. Pure rule `pointerIndex(rows)`: the tapped row
  if shown, else the first shown chosen row (`data-chosen`), else the first
  shown cursor row (`data-cursor`). A tap holds the pointer until the panel
  changes a `data-chosen` or `data-cursor` mark; then the marks decide again.
  A MutationObserver on each panel (and on `<html>`, where panels open and
  close) recomputes; a capture-phase click listener records taps. It never
  presses anything and reads no game memory, so nothing goes in `semantic/`.
- `web/css/app.css`, "Menu pointer" (last block): the image in the row's left
  padding (14 x 10 px, inside `.btn`'s 16 px padding), so text does not move
  and the 44 px target is unchanged; `pointer-events: none`; a 2 px bob,
  `animation: none` under `prefers-reduced-motion: reduce`.

## Decisions (agent defaults, Trip mode rule 11)
- Split: part 1 is the pointer for all six panels; part 2 is the per-panel
  layouts (portrait and landscape), a follow-up issue.
- Which row: last tapped, else chosen, else game cursor (see above). The main
  menu and battle panels mark neither chosen nor cursor rows, so the pointer
  shows there only after a tap. Marking their read cursor is left for part 2.
- Placement inside the row, not outside it: panels clip overflow in places,
  and outside placement would need spare width in every layout.
- Known limit: the landscape battle-crop strip pads its buttons by 4 px, so
  there the pointer can touch a long label. Not measured on a device.

## Tests (Tier 1)
`web/test/menu-pointer-browser.test.js` (Chromium + WebKit, iPhone 14 Pro):
the pure rule; flag off: no pointer even with a chosen row and a tap; flag
on, for each of the six panels: chosen row, follows a tap, a new mark takes it
back, the cursor row when nothing is chosen, row still >= 44 px, image from
`img/pointer.svg`, `pointer-events: none`, animation on; the image is served
from the app's origin; switching the flag in a visit; reduced motion stops the
animation. Rows are test rows appended to each panel, so no panel's tap path
runs. `iphone-profile` picks the flag up as before.

## Tier 3 (deferred, #123)
Pointer readable at phone size; bob not distracting; nothing hidden by the notch.
