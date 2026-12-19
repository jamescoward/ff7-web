# #392: battle status in the command panel

Labs flag `battle-status-panel` (off by default; needs `battle-panel`). Owner decisions (chat, 2026-12-18): fold the party status into the battle command panel; HP and MP as numbers, no bar; ATB as a bar, no number.

## What it does
- `web/js/battle-status-panel.js` adds a `.bp-status` block as the panel's first child, only while both flags are on (flag off: the panel's DOM is as before; the block is removed when the flag goes off).
- It polls `mode()` and `partyStatus(0..2)` at 4 Hz, as the strip does. The acting slot is the battle panel's own `view.actor` (command, list or target view), so it adds no reads of its own for that.
- The line model is `battleStatusLines(results, active)` in `semantic/party-gauges.js`: pure, over partyStatus results, through `partyGauges()`. An unconfirmed result, an empty slot, or a slot with no confirmed value gets no line; an unconfirmed value gets a null part, drawn as an empty column.
- Between menus the panel stays up with only the lines: `battlePanel.setHold(on)` (new). It changes no view and sends nothing; it only counts while `battle-panel` is on.
- While the flag is on, `<html data-battle-status-on>` hides `#hud` (CSS) and gives the strip's reserved height back to the picture in the safe-layout budget. The strip module and its output are unchanged.

## Agent defaults (Trip mode rule 11)
- **MP on compact lines: yes.** It fits at 393 px wide in one 16 px line (label, HP, MP, bars), and the panel's buttons keep their size.
- **Limit:** a thin bar under ATB; full gets a white outline (as does a full ATB).
- **Landscape (cropped battle):** a header row above the buttons pushed the panel onto Start/Select (panel bottom 330 px against the pill's top 316 px, iPhone 14 Pro standalone). So only the acting member's header shows, in a 104 px column left of the four buttons (label and bars, then HP, then MP), and the button labels wrap to two lines at 10 px. Compact lines are left out, and between menus the panel stays hidden in landscape.

## Measured (Tier 1, Chromium, iPhone 14 Pro portrait 393×852, standalone insets)
| | panel | strip | total | picture height |
|---|---|---|---|---|
| today (`battle-panel`, `battle-hud`) | 106 | 84 | 190 | 294.75 |
| with `battle-status-panel` | 173 | hidden | 173 | 294.75 |

Same numbers with `safe-layout`. The picture is the same height both ways: with `battle-panel` up, the portrait page already scrolls (`data-battle-panel-on`), so the 17 px saved shortens the page rather than growing the picture. Whether the picture looks larger on the phone is a Tier 3 question.

## Not verified
- The device (Tier 3, deferred to #123).
- Names: labels are "Slot N" until #391 part 2.
