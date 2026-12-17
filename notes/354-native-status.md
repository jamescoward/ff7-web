# #354: native Status panel (Labs flag `native-status`)

Follows #353 (`notes/353-status-screen.md`), which found the Status screen (`menuOverlay` 5) and its member index.

## What changed
- **`semantic/addresses.js`:** new confirmed entry `statusMember` (0x801D1E1C, s8), the Status screen's member (party slot 0-2). Its evidence is #353's Tier 2 runs: a track check found it (43b), and plain reads confirmed it: one R1 reads 1 with a matching rerun (43d, the entry's scenario), L1 from slot 0 wraps to 2 (43e), and the screen opened from party pick 2 reads 2 (43f). No new Tier 2 scenario: the scenario named by the entry already reads the address (the address-table test checks that).
- **`semantic/layer.js` `statusScreen()`:** `{ open, member }`. `open` is true while a confirmed menu mode shows overlay 5. `member` is `statusMember` when that entry is confirmed and reads 0-2, otherwise null. The overlay byte is read only while the screen is open.
- **`semantic/status-screen.js`:** pure data and functions, platform-neutral. `STATUS_SCREEN_ACTIONS` lists the only presses the panel sends (Prev = L1, Next = R1). `statusPanelLines(status, equip, names)` builds the label/value lines from `partyStatus` and `equipment`, leaving out any value that isn't an integer and any group whose read failed. `statusMemberTitle` builds the heading. Exported to `status-screen.json`.
- **`web/js/native-status.js`:** the panel. It polls at 4 Hz. While the Status screen is open it shows the heading (slot and character id), HP, MP, limit bar, weapon, armor, accessory, and weapon and armor materia. It has Prev, Next and Hide. A press holds for 100 ms, then stays released for 100 ms before the next press is accepted, so that the game sees a new press. The panel doesn't predict the member: it shows the one read back. It sends nothing unless Prev or Next is tapped. It is themed under `menu-theme` (added to `THEMED_PANELS`).

## Left out (not confirmed)
Level and experience, base and derived stats, limit level and learned limits, status effects, and the screen's other pages. The reason for each is in `notes/353-status-screen.md`. Character names are left out too: there is no name kind for characters in the `game-names` tables, so the heading shows the character id.

## Hypotheses still open
- With an empty party slot, do R1 and L1 skip it? (The reviewer of #353 suggested this.) The panel copes either way: it shows whatever slot is read back, and an empty slot shows the heading with no values (browser test). Only confirmed reads are shown: a read with `confirmed: false` is left out as a whole (browser test).
- Prev/Next with the pad's own L1/R1: the panel follows the game either way, because it reads the member back.

## Tests
- Tier 1 unit: `runner/test/unit/semantic-status-screen.test.js` covers the entry, the reader on synthetic memory (open, member, out of range, another overlay, outside the menu, the entry unconfirmed), and the pure lines (ids, names, left-out values).
- Tier 1 browser (Chromium and WebKit): `web/test/native-status-browser.test.js` uses a fake source that simulates R1/L1 with wrap. It checks: flag off; shown only while open; confirmed values only, with an unconfirmed MP left out; an unread member; a failed read; Next/Next/Prev/Prev sends exactly R1, R1, L1, L1, ignores a tap while a press runs, and follows the member read back; the classic pad still works while the panel is up; Hide; layout on iPhone 14 Pro portrait and landscape, with and without `safe-layout` (44 px targets, covers the picture, no horizontal scroll). The suite also runs under `menu-theme` (`themed-panels-browser.test.js`).
