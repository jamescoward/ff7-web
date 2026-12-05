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

## Part 2, Item panel (PR #331, 2026-12-03)
Agent defaults (Trip mode rule 11), recorded on #288.

- **Arrangement.** The game's Item screen has its help line across the top,
  the party on the left and the item list on the right. With the theme,
  `#native-item.ff-window` is a grid in that arrangement: `.ni-head` across the
  top (with a divider), `.ni-party` in a left column (2fr), `.ni-items` (still
  two to a line, row order) and `.ni-pager` in the right column (3fr), and
  `.ni-nav` across the bottom below a divider. CSS only: no markup change, so
  the DOM order (tab order) and every tap path are as without the theme.
- **Same in both orientations.** The picture is about as wide in portrait and
  landscape on an iPhone 14 Pro (393 and 457 px), so one grid serves both.
  Putting the party beside the list saves about two lines of height, so the
  panel scrolls less than the stacked layout.
- **Party rows wrap** (`white-space: normal`) instead of being clipped by
  ellipsis in the narrower column; in portrait the label `Slot 1  HP …  MP …`
  breaks over three lines. Keeping `HP 9999/9999` on one line would need a
  markup change in `memberLabel` (not presentation-only); left as is.
- **Item labels left-aligned** after the pointer's padding, as the game's list.
- **Landscape top bar.** The top bar sits over the picture's top-left corner
  in landscape and hid the header and the first party row (also true without
  the theme, unchanged here). The themed panel starts below it
  (`padding-top: calc(62px + env(safe-area-inset-top))`), as the Save panel
  already does, and scrolls inside itself.
- **Test.** `web/test/panel-layout-item-browser.test.js`: flag off, the parts
  stack in DOM order; flag on (portrait and landscape, with and without
  safe-layout), header on top, party left of the list, pager under the list,
  Back/Hide below both columns, rows in order and left-aligned, party text not
  clipped, nothing under the top bar, targets ≥ 44 px, no overlaps, no
  horizontal scroll, and the panel still covers the picture. Mutations checked:
  without the grid rule 4/6 fail; without the landscape padding, the two
  landscape flag-on cases fail ("part at 8 under the top bar (bottom 56)").

### Next slices
Battle, Equip, Materia, Save: one PR each.

## Part 2, Equip panel (PR #332, 2026-12-04)
- **Arrangement (agent default).** The game's Equip screen has the character
  on the left of its top window, the three slots (weapon, armor, accessory)
  one under another on the right, and the list of spares below the slots on
  the right. `#native-equip.ff-window` is a grid in that arrangement:
  `.ne-head` across the top (divider), `.ne-members` in a left column (2fr),
  `.ne-slots` one to a line then `.ne-rows` (two to a line, index order) in
  the right column (3fr), and `.ne-nav` across the bottom below a divider. CSS
  only, as Item: DOM order and tap paths unchanged. Same grid in both
  orientations.
- **Slots one to a line** (they were three side by side): each slot label
  gets the column's full width, which matters once `game-names` puts real
  names in them.
- **Member rows wrap** instead of being clipped (`Slot 1  Wpn …  Arm …  Acc …`
  takes two lines in both orientations with ID labels).
- **Slot and row labels left-aligned** after the pointer's padding.
- **Landscape:** the themed panel starts below the top bar, as Item and Save.
- **Test.** `web/test/panel-layout-equip-browser.test.js`, the same checks as
  Item's (slots in order one to a line, rows under the slots two to a line,
  members not clipped). Mutation: with the slots kept three to a line, 4/6
  fail.

### Next slices
Battle, Materia, Save: one PR each.

## Part 2, Materia panel (PR #336, 2026-12-04)
- **Arrangement (agent default).** The game's Materia screen has the
  character on the left of its top window, the materia slots in a row on the
  right, and the materia list as a single column on the right below them (the
  window on the left below is a detail window this panel has no data for).
  `#native-materia.ff-window` is a grid in that arrangement: `.nm-head` across
  the top (divider), `.nm-member` in a left column (2fr, wraps), `.nm-slots`
  (the two weapon slots, side by side as the game's slot row) then `.nm-list`
  (one materia to a line, slot order) in the right column (3fr), and `.nm-nav`
  across the bottom below a divider. The lower left stays empty. CSS only, as
  Item and Equip: DOM order and tap paths unchanged. Same grid in both
  orientations; the list scrolls inside the panel.
- **Labels left-aligned** after the pointer's padding, for slots and materia.
- **Landscape:** the themed panel starts below the top bar, as Item, Equip
  and Save.
- **Test.** `web/test/panel-layout-materia-browser.test.js`, the same checks
  as Equip's (slots side by side in order, materia rows under the slots one to
  a line, member not clipped). Mutation: with the list left two to a line,
  4/6 fail.
- **Open for Tier 3:** with `game-names` on, a slot label such as
  `Wpn 1: <name>` may be cut off with an ellipsis in portrait (about 160 CSS
  px per slot).

### Next slices
Save, battle: one PR each.

## Part 2, Save panel (PR #337, 2026-12-05)
- **Arrangement (agent default).** The game's Save screen lists its data
  files one to a line in one large window, a few at a time, and scrolls; the
  Yes/No question opens in a small window over it. `#native-save.ff-window`
  is a one-column grid: `.ns-head` across the top (divider), `.ns-files` (the
  15 files one to a line, file order) in a row that takes the remaining
  height and scrolls inside itself, `.ns-ask` below it while it asks, and
  `.ns-nav` (Use card 1, Back, Hide) across the bottom below a divider. The
  panel itself no longer scrolls, so Back and Hide stay in view however far
  the list is scrolled. CSS only: DOM order and tap paths unchanged.
- **Question in its own row, not over the list.** Overlaying it like the
  game's window would cover file rows (overlapping targets). Cost: in
  portrait with `safe-layout`, two files show at once, and one while the
  question asks (portrait without `safe-layout` and landscape show about
  three).
- **Labels left-aligned** after the pointer's padding.
- **Landscape:** the panel already started below the top bar (#257).
- **Test.** `web/test/panel-layout-save-browser.test.js`: files one to a line
  in order, the list scrolls and the panel does not, the nav row stays inside
  the panel's bottom edge before and after scrolling to file 15 (the reviewer
  note from the Materia slice), targets and overlaps where shown. Mutation:
  with the themed list left three to a line, 4/6 fail.
- **Open for Tier 3 / later:** the list does not scroll itself to the game's
  cursor while a plan runs (that is JS, outside this slice's CSS-only
  scope); a later slice could call `scrollIntoView` on the cursor row.

### Next slices
Battle: one PR.

## Part 2, battle panel (PR #338, 2026-12-05)
- **Arrangement (agent default).** The game's battle command window is one
  column of commands, read top to bottom in the cursor's Up/Down order, and
  its Magic window shows spells three to a line. Without the theme, the panel
  is two rows of 44 px buttons in every view, so the pad does not move when
  the view changes (#116, #253). The theme keeps that. In portrait,
  `.battle-panel.ff-window .bp-commands` flows by column
  (`grid-auto-flow: column`, two rows): rows 0 and 1 down the left column,
  rows 2 and 3 down the right, labels left-aligned after the pointer's
  padding. CSS only: DOM order and tap paths unchanged.
- **Lists.** The Magic list (`.bp-list[data-list="magic"]`) is three to a line.
  The Item list stays two to a line: one column, as in the game, would show
  only two entries in this height. Labels are left-aligned.
- **Targeting** (Prev, Next, Confirm, Back) is unchanged.
- **Landscape.** The themed rules are portrait-only, so the cropped battle's
  one row of four (#235) is unchanged.
- **Test.** `web/test/panel-layout-battle-browser.test.js` covers the
  command, targeting, Magic and Item views, with the battle strip and
  `safe-layout` each on and off, and checks that all four views have one
  height. Mutation: with the themed block removed, 4 of 5 cases fail.
- **Save nit fixed:** the Save comment now says two or three files show in
  portrait (two with `safe-layout`).

### Part 2 is complete
All six panels have their themed layout. Left for later, if wanted: a
shorter main menu (#315), and the Save list scrolling itself to the game's
cursor (JS).
