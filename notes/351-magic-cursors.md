# #351: Magic screen cursors

This follows #348 (`notes/348-magic-screen.md`).

## Why a track search
Xeeynamo/ff7-decomp @ `33ce78c` (reference only) has no Magic menu overlay: `src/menu` holds only bginmenu, cnfgmenu, itemmenu, savemenu and title, and `config/` has no symbols file for a magic menu (the `symbols.magic-*` files are per-spell battle effects). So the cursors have no source, and this issue uses #216's format 2 `track` check over the `overlay` window, as #244 did for Materia.

## Save
`harness/saves/disc1-md1stin-magic-party.json`, all author-chosen: party Cloud, Barret, Tifa (records 0, 1, 2), HP 200/600, 100/500, 100/400; Cloud MP 300/300; Cloud's weapon holds materia 53 (AP 40000) and 49 (AP 0), the IDs #253 and #348 used. A source claim, not read: 53 is Restore and 49 is Fire in the Black Chocobo wiki's Materia ID Guide (https://sourceforge.net/p/blackchocobo/wiki/Materia_ID_Guide/). No name goes in a scenario.

## Attempt 1, step 1: search scenarios (`runner/test/unit/magic-cursor-scenarios.js`)
Each opens the Magic screen as #348's 39a does (planned move to row 1, Circle every 60 frames until `menuOverlay` reads 2, 120 frames). Each press is 4 frames, then 30 frames before the mark. Every search is `mayMiss`: each rests on a hypothesis.
- `40a-magic-category-track`: Down, Down, Up, Up; category 0, 1, 2, 1, 0 (three categories, and the cursor moves onto one with no materia for it).
- `40b-magic-spell-track`: Circle opens the spell list (#348), then Right, Right, Left, Left, Down, Up. Three hypotheses for a three-column grid opening on its first entry: column 0, 1, 2, 1, 0, 0, 0; row 0, 0, 0, 0, 0, 1, 0 (weak); one index row × 3 + column 0, 1, 2, 1, 0, 3, 0.
- `40c`/`40d-magic-spell-offset-track-*`: in the list, marks after 0, 4, 5, …, 10 Downs; offset max(0, d − (P − 1)) for P = 5–7 (40c) and 8–10 (40d). Assumes the list has at least 11 rows (as when every spell has a fixed place); a short list does not scroll.
- `40e-magic-target-track`: a second Circle picks the first spell (#348), then Down, Down, Up, Up; target 0, 1, 2, 1, 0 (starts on party slot 0). No Circle follows, so nothing is cast. The target cursor may live outside the overlay window; then this search misses.

## Results
(pending: Tier 2 on the PR)
