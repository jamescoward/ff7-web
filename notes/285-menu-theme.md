# #285: menu theme (Labs flag `menu-theme`)

## What it is
One shared window style for the six native panels (`menu-panel`, `battle-panel`,
`native-item`, `native-equip`, `native-materia`, `native-save`), behind the Labs
flag `menu-theme` (off by default, `tier3-deferred`).

- `web/js/menu-theme.js` puts the class `ff-window` on each panel's root (ids in
  `THEMED_PANELS`) and `data-menu-theme-on` on `<html>` while the flag is on, and
  takes them off when it is switched off. It reads no game memory and holds no
  FF7 knowledge, so nothing goes in `semantic/`.
- `web/css/app.css`, "Menu theme" (last block): the look, as `--ffw-*` tokens on
  `:root` and rules scoped under `.ff-window`. With the flag off no rule applies.
- The pure helpers `parseColor`, `luminance` and `contrastRatio` (WCAG 2.x) are
  used by the test to compute contrast from the tokens.

## Decisions (agent defaults, Trip mode rule 11)
- **Colours** are chosen by hand to evoke a blue menu window, not sampled from
  the game: gradient `#2c4fb4` → `#0c1a52`, text `#f4f6fb`, accent `#ffe08a`,
  muted `#ccd4ea`, disabled `#a9b5d8`, rows `#1b3484`, chosen row `#3354bc`,
  used save file `#284a9e`.
- **Contrast targets:** text, accent and muted text ≥ 4.5:1 on both gradient
  stops and every row background; disabled text ≥ 3:1 (WCAG exempts disabled
  controls from 4.5:1; 3:1 keeps them readable in sunlight). The first chosen-row
  colour, `#3a5fcc`, failed with the accent (4.41:1); the test caught it.
- **Disabled rows** are greyed by colour with full opacity instead of the
  panels' `opacity: 0.4`, so the window's gradient does not show through them.
- **One selected state:** the chosen row (`data-chosen`), a pressed row
  (`:active`) and a chosen member line share `--ffw-row-on`; the game's cursor
  keeps its outline (`--ffw-cursor`). A used save file gets its own,
  darker `--ffw-row-used`, so it stays distinct from the chosen file.
- **Tokens are opaque** so contrast is computable; #287 replaces `--ffw-top` and
  `--ffw-bottom` (and may derive the row colours) from the player's Config colours.
- **Landscape battle crop:** that layout sets the battle panel's background to
  `none` with a more specific rule; the theme does not override it, so there
  only the rows are themed. Fine for a 4-button strip over the pad band.

## Tests (Tier 1)
`web/test/menu-theme-browser.test.js` (Chromium + WebKit): flag off leaves every
panel root without the class, gradient or border; flag on themes all six and
every token resolves to an opaque colour; contrast from the tokens; switching the
flag in a visit; menu-panel rows ≥ 44 px, chosen and disabled states.
`iphone-profile` picks the new flag up automatically (layout checks pass in all
four profiles with it on).
