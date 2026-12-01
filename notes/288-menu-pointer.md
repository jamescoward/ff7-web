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

## Part 2, slice 1: main menu panel layout (PR #314)
- **Layout (agent default, Trip mode rule 11).** With `menu-theme` on, the
  ten commands form one window of left-aligned labels (two to a line, in
  cursor order, after the pointer's padding), and Back and Close sit on their
  own line below a divider, as the game keeps its command window apart. The
  panel keeps its line positions (319 px against 306 px: the divider adds
  13 px).
- **Dead end: a shorter layout.** First tried: Back and Close in a left column
  (where the game shows the party; the panel has no party data, and adding
  it would mean new memory reads), commands two to a line on the right: 260 px
  instead of 306 px. It broke the existing menu-panel test "Back and Close
  press Triangle; the classic pad still works" with the flag on: that test
  taps the pad's Cross at its box without scrolling it into view, and passes
  only because tapping Back on an overflowing panel scrolls the page. With a
  panel that fits, Cross stays at y 855 of a 660 px viewport and the tap hits
  nothing. The contract allows new tests only, so the test is not changed
  here: #315 makes it scroll Cross into view first, after which the shorter
  layout can be tried again. A single command column as in the game would be
  ten 44 px lines (about 480 px) and push the pad off screen.
- **Markup.** `buildPanel` wraps the rows in `.mp-cmds` and Back/Close in
  `.mp-navs`. Both are `display: contents` without the theme, so the flag-off
  grid, DOM order, tab order and every tap path are unchanged; with it, each
  is its own two-column grid spanning the panel.
- **Landscape** stays hidden, as before (#166; the existing suite asserts it).
- **Not done here:** marking the main menu's read cursor (`data-cursor`) would
  need the panel to poll `menuCursor()` outside a plan, which is behaviour, not
  presentation; left for its own issue if wanted.

### Reviewer follow-ups from part 1 (done in this PR)
- `web/test/with-labs.mjs` preloads extra Labs flags (`WEB_LABS`) into every
  Playwright context; `web/test/themed-panels-browser.test.js` runs the nine
  panel suites unchanged with `menu-theme` on, in CI too. A child `node --test`
  inherits `NODE_TEST_CONTEXT` and would then report in the binary protocol,
  so the wrapper removes it.
- `panel-layouts-browser.test.js` checks that row text does not move when the
  pointer appears, in all six panels (a mutation that pads the pointed row
  makes it fail: "menu-panel: x moved (17 -> 25)").
- `createMenuPointer().destroy()` now removes `data-pointer` from every row.

### Next slices
Battle panel, Item, Equip, Materia, Save: one PR each, same pattern (CSS under
`.<panel>.ff-window`, groups `display: contents` when the theme is off).
