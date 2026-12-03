# #286: menu font

Under the Labs flag `menu-theme` (off by default, `tier3-deferred`), the
themed native panels (`.ff-window`) draw their text in a self-hosted subset of
**Nunito** (SIL OFL 1.1). The licence choice is the owner's: the PR carries
`needs-owner` and waits for approval before merge.

## Shortlist (checked 2026-12-03)

All three come from https://github.com/google/fonts at commit
`a3ce071dcb9e6fee84b92523b8064a9eee8742ad`. Each licence was read from the file
in the repository at that commit, not from a description of it.

| Font | Licence (file read) | Reserved Font Name | Upstream (per `METADATA.pb`) | Source file, SHA-256 | Coverage of the panel set* | Subset WOFF2 |
|---|---|---|---|---|---|---|
| **Nunito** (chosen) | OFL 1.1 (`ofl/nunito/OFL.txt`) | none | googlefonts/nunito @ `8c6a9bb` | `Nunito[wght].ttf`, `bb55a5ca…e85207` | all but arrows and triangles | 21,084 B (variable 400–700) |
| Varela Round | OFL 1.1 (`ofl/varelaround/OFL.txt`) | "Varela", "Varela Round" | googlefonts/Varela-Round-Hebrew @ `9bb2c89` | `VarelaRound-Regular.ttf`, `e1e47eb6…6aa2` | all but arrows and triangles | 18,608 B (one weight) |
| M PLUS Rounded 1c | OFL per `METADATA.pb`; no `OFL.txt` found at `ofl/mplusrounded1c/` (not verified) | not checked | coz-m/MPLUS_FONTS @ `eb60490` | `MPLUSRounded1c-Medium.ttf`, `8c4bf1b2…972d` | everything | 14,220 B (one weight of seven files) |

\* The panel set: U+0020–007E, U+00A0–00FF, U+2013–2014, U+2018–201D, U+2022,
U+2026, U+2190–2193, U+25B2, U+25B6, U+25BC, U+25C0. The non-ASCII characters
the app's own JS and HTML use today are …, —, →, × and é; the rest is headroom
for names the player types.

Specimen: [`286-font-specimen.html`](286-font-specimen.html) (open it from a
checkout; the two other candidates load from Google Fonts on that page only).
Sample text is original. Seen in Chromium on 2026-12-03: all three render the
digits at one width, as the theme's tabular figures need.

## Decision (agent default, Trip mode rule 11)

Nunito, because:
- it is one variable file covering 400–700, so the panels' normal and bold text
  both use real outlines (Varela Round has one weight, so bold is synthesised;
  M PLUS would need several files);
- it has no Reserved Font Name, so the subset, a Modified Version under the
  OFL, may keep its name (Varela Round's subset would have to be renamed);
- its licence file is in the source folder at the pinned commit (M PLUS's was
  not found there);
- its rounded terminals and open shapes read as clean and slightly rounded at
  12–17 px, close in feel to the game's menu text without being derived from it.

The licence stays the owner's decision (issue contract): `needs-owner` on the PR.

## What shipped

- `web/fonts/nunito-menu.woff2`: weight axis 400–700, name table updated, the
  panel set above (Nunito lacks the arrows and triangles, so they drop out),
  features `kern`, `liga`, `tnum`, `lnum`. 21,084 bytes; limit 60 KB.
  The build is reproducible: two runs with `SOURCE_DATE_EPOCH=1796256000` gave
  the same SHA-256. Commands in `web/fonts/NOTICE.txt`.
- `web/fonts/OFL.txt`: the licence, copied unchanged.
- `web/fonts/NOTICE.txt`: author, source at pinned commits, both hashes, the
  changes made, and the rebuild commands. The repository has no project-level
  notices file yet, so the notice lives next to the font; a top-level
  `NOTICES` file would be an owner decision.
- `web/css/app.css`: `@font-face` "FFW Menu" with `font-display: swap` and a
  `unicode-range` limited to the subset, and a `--ffw-font` token used only by
  `.ff-window`. Fallback stack: `ui-rounded` (SF Pro Rounded on Apple
  platforms), `-apple-system`, `BlinkMacSystemFont`, `Segoe UI`, `sans-serif`.

With the flag off no rule names the family, so the browser never fetches the
file (`font-face` is lazy: a face loads only when rendered text needs it).

## Tests

`web/test/menu-font-browser.test.js` (Tier 1, Chromium and WebKit, iPhone 14 Pro):
- the file is WOFF2 and at most 60 KB; `OFL.txt` is next to it; `NOTICE.txt`
  names the shipped file's SHA-256;
- flag off: all six panels shown with text, no request under `/fonts/`, the
  face stays `unloaded`, and rows don't name the family;
- flag on: the face is `loaded`, the only font request is the app's own
  `/fonts/nunito-menu.woff2`, nothing leaves the origin, every panel's rows
  start their stack with "FFW Menu", and rows stay 44 px targets.

Not verified here: WebKit (not installed in the agent container; CI runs it),
and how it looks on the owner's iPhone (Tier 3, deferred).
