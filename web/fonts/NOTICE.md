# Fonts: notice and provenance

The project's own code is GPL-2.0-or-later. The font file in this folder is a
separate work under its own licence, shipped alongside the code (#286).

## `nunito-menu.woff2`: Nunito, subset

- **Font:** Nunito, by Vernon Adams, Cyreal and Jacques Le Bailly.
  Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito).
- **Licence:** SIL Open Font License, Version 1.1. The full text is
  [`OFL.txt`](OFL.txt), copied unchanged from the source below. The copyright
  line declares no Reserved Font Name.
- **Source:** `ofl/nunito/Nunito[wght].ttf` in https://github.com/google/fonts at
  commit `a3ce071dcb9e6fee84b92523b8064a9eee8742ad` (Google Fonts' build of the
  upstream repository https://github.com/googlefonts/nunito at commit
  `8c6a9bb9732545b9ed53f29ec5e1ab0ff53c4e6f`, per that folder's `METADATA.pb`).
  SHA-256 of the source file: `bb55a5ca5c2042335b3991af27c4d0705d0ef41cac6164ac737fd8f2a1e85207`.
- **Changes (a Modified Version under the OFL):** the weight axis limited to
  400–700 (name table updated to match, so it reads "Nunito Regular"), glyphs subset to U+0020–007E, U+00A0–00FF, U+2013–2014,
  U+2018–201D, U+2022 and U+2026, layout features limited to `kern`, `liga`,
  `tnum` and `lnum`, and the result compressed as WOFF2. No outlines were
  edited. SHA-256 of the result:
  `d71c1408c5cda0627befbefe414e7b88f6d8b19694571916b168748169e86fe5` (21,084 bytes).
- **Not derived from the game:** Nunito is a general-purpose rounded sans
  serif; nothing in it comes from FF7's lettering.

### Rebuild

With fontTools 4.69.1 and brotli 1.2.1 (`pip install fonttools==4.69.1 brotli==1.2.1`),
from a folder holding the source file. `SOURCE_DATE_EPOCH` fixes the `head`
table's timestamp, so two runs give the same bytes (checked twice, 2026-12-03):

```sh
export SOURCE_DATE_EPOCH=1796256000
python3 -m fontTools.varLib.instancer 'Nunito[wght].ttf' wght=400:700 --update-name-table -o nunito-400-700.ttf
python3 -m fontTools.subset nunito-400-700.ttf \
  --unicodes='U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201D,U+2022,U+2026,U+2190-2193,U+25B2,U+25B6,U+25BC,U+25C0' \
  --flavor=woff2 --layout-features='kern,liga,tnum,lnum' --output-file=nunito-menu.woff2
```

The arrows and triangles in that list are not in Nunito, so they drop out; the
CSS fallback stack draws them.
