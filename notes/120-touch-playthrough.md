# #120: headless touch-action playthrough (reactor entrance → first save point)

## Design
- **One growing scenario.** 63 of the 64 Tier 2 slots were taken when this started (2026-11-14), and the cap is in `harness/private-eval/`, a protected path (owner question 2 on #81). So `harness/scenarios/touch-playthrough.json` is the single playthrough scenario. Its input is one generated segment per stretch (`harness/scenarios/segments/touch-<n>-*.json`). A new stretch appends a segment, and the end checks and snapshot move to the new end.
- **Earlier stretches stay checked.** Each stretch ends on a `wait.until` (mode or field ID). A timeout fails the scenario and stops it there, so a later push cannot silently skip an earlier stretch.
- **Generated, not hand-written.** `runner/test/unit/playthrough-scenarios.js` builds the files from the touch layer:
  - walking: `createFieldDrag()` from `web/js/field-drag.js`, given a 40 px drag (short of `RUN_DISTANCE`, so no Cross), and its mask is turned into button names;
  - field buttons: `FIELD_ACTIONS` (`semantic/controls.js`);
  - battle turns: `battlePanelPlan` (`semantic/battle-panel.js`, #116) through `scriptFromPlan` (#111), then `BATTLE_PANEL_ACTIONS.select` and `.confirm`.

  `runner/test/unit/playthrough.test.js` fails if the committed files differ, if a held button is not one a touch control offers, or if a memory address differs from the confirmed `semantic/addresses.js` entry.
- **format 2 limits.** A `press` holds one set of buttons, so "drag up while tapping Interact" holds both for 15 of every 20 frames: a re-landed drag gives the same mask, because `field-drag.js` keeps no direction across a release. Scripts are linear, so the generator must know how many battle turns to plan (see stretch 1).

## Stretch 1: reactor-entrance → first guard battle → md1_1 (`touch-1-first-battle`)
1. Drag up with Interact taps until `gameState` = battle. #76 reached it in 839 frames from `field-after-menu`; this stretch starts directly at `reactor-entrance` (hypothesis: the same walk works).
2. Wait for BattleMenuInit (`battleMenuWidget` = −1). Then **two Attack turns with the battle panel**. Each one: wait for the command menu (widget 1); check the row is 0 (the executor's start check); run the plan (empty for row 0); tap select (○); wait for targeting (widget 0); tap Confirm (○); wait for widget −1. The battle has two guards and one Attack fells at most one, so it lasts at least two turns.
3. Until field mode: ○ every 30 frames. That is Command 1 (empty plan) and Confirm as the panel offers them, for any further turns, plus the classic pad's ○ on the result screens (auto-controls shows the classic pad outside field mode, and the panel is hidden then). The number of extra turns is unknown. Once Tier 2 shows it, the generator can plan them all as turns.
4. Interact taps until the picture is still for 5 s (as `reactor-next-0-after-battle`), then drag up-left until the field ID leaves md1stin (#77), then #77's load rule.

End checks: field ID 0x75 (md1_1), field mode, Cloud's HP in 1..9999, rerun match. Snapshot `touch-md1-1`.

## Results
### Attempt 1 (`5c866b4`, tier2: 63 pass, 1 fail)
| scenario | metrics |
|---|---|
| touch-playthrough | **battle_wait 839**, **turn1 496**, turn2 0, end_wait 0, next_wait 0, next_ok 0, hp_ok 0, match 0 |

Reading:
- **Dragging up with Interact taps from `reactor-entrance` reaches the first guard battle** in 839 frames, the same as #76 from `field-after-menu`. The menu open/close before it changes nothing.
- Cloud's first command menu opened 496 frames after BattleMenuInit (widget −1 → 1).
- Then a wait timed out: one of turn 1's row check, target selection (widget 0) or command taken (widget −1), each within 30 frames, or turn 2's command menu within 1800 frames. A timeout zeroes every later metric, so this run can't say which.
- Every other scenario passed unchanged.

### Attempt 2 (diagnostic)
`t1_target` and `t1_done` are the frames of turn 1's target and taken waits. Turn 2's menu wait is 3600 frames, in case the guards' actions hold Cloud's next turn. **Likely cause, fixed in the same push:** attempt 1 pressed select one frame after the menu opened, but `reactor-mode-4f`, which confirmed these values, left the menu for 30 frames first. A press during the menu's opening may be ignored, so each turn now waits `MENU_SETTLE` = 30 frames before the row check (a real tap can't land in the panel's first frame anyway). `next_ok` and `hp_ok` stay as checks without metrics (the limit is 8).

### Attempt 2 results (`370ccb5`, tier2: 64 pass, 0 fail)
| scenario | metrics |
|---|---|
| touch-playthrough | battle_wait 839, turn1 496, **t1_target 1, t1_done 1, turn2 752**, end_wait 482, next_wait 495, match 1 |

Reading:
- **Stretch 1 passes with touch actions only.** The end checks held: md1_1 (0x75), field mode, Cloud's HP in 1..9999, and the rerun from `reactor-entrance` matched.
- **The cause of attempt 1 was the immediate tap.** With 30 frames between the menu opening and the tap, select reaches target selection one frame after the press (t1_target 1), and Confirm takes the command one frame after its press (t1_done 1), as #110 saw.
- Cloud's second command menu opened 752 frames after the first command was taken. After turn 2, 482 frames of Command 1 / Confirm and result-screen taps ended the battle. How many of those were extra Attack turns is not measured; two planned turns plus the fallback win the battle.
- The walk off took 495 frames, the same as `reactor-next-1-walk-off` (#77). The after-battle field state matches #77's.
- Every other scenario passed unchanged.

### Run 2
The next push repeats the same script, to check determinism (the acceptance asks for two runs).

## Stretch 2: md1_1 → md1_2 (`touch-2-md1-1-walk`, PR #197)
Only one Tier 2 slot, so stretch 1's waits stay in the scenario (a timeout still fails it) but its metric names are dropped: the 8 metrics go to the current stretch.

### Attempt 1 (`4237845`, probe; tier2: 64 pass, 0 fail)
In md1_1 just after it loads: wait 30 frames, mark, drag up 20 frames.
| scenario | metrics |
|---|---|
| touch-playthrough | gw0_to 116, gw1_to 118, g0x −1, g0y −1, g1x −1, g1y 1, up_dx 1, up_dy 1 |

Reading:
- md1_1 gateway 0 leads back to md1stin (116); **gateway 1 leads to md1_2 (118 = 0x76)**.
- Gateway 1's first end lies at −x, +y from the player (signs of x1/y1 only; the line could still straddle the player in x).
- A drag up moves the player +x, +y, as in md1stin (`reactor-field-5-walk-up`), so the camera is turned the same way, and the md1_2 exit is **up-left**, the drag that left md1stin.
- Stretch 1's waits all held (the scenario passed), so stretch 1 repeated for a third run.

### Attempt 2 (diagnostic walk)
A fixed 2400-frame drag up-left with Interact taps (15 of every 20 frames), no `wait.until`, so the end checks report where it got to: `map_cur` and `game_state` at the end, the signs of both ends of gateway 1 against the player (in whatever field it ends in), and the signs of the player's move. The goal check is md1_2 (0x76) in field mode. #101 held Up+Left in md1_1 for 5236 frames (from a generated save, progress 6) and met a random battle without leaving, so up-left alone may hit a wall; if so, attempt 3 uses these signs to route round it.

### Attempt 2 results (`6a723f2`, tier2: 63 pass, 1 fail)
| scenario | metrics |
|---|---|
| touch-playthrough (fail) | map_cur 117, game_state 1, g1x 1, g1y 1, g1x2 1, g1y2 1, mv_dx −1, mv_dy −1 |

Reading:
- **2400 frames of up-left did not leave md1_1**; the game is in field mode at the end, so no battle or menu.
- Over the walk the player's PosX and PosY both fell. A drag up moves +x/+y, so up-left was expected to give mostly +y; the net −x/−y suggests a wall, a slide along one, or a scene moving Cloud (the Interact taps may have started one). Not resolved: there are no metrics for it.
- At the end **both ends of gateway 1 (to md1_2) lie at +x/+y** from the player: the direction a drag up moves.
- Every other scenario passed unchanged.

### Attempt 3 (last of 3)
The same up-left leg (its end state is known), then mark and drag **up** with Interact taps for 1200 frames. Same checks and metrics, with the move signs over the up leg only. If it still doesn't arrive, stop and report on #120 (attempt budget used).

### Attempt 3 results (`423bc94`, tier2: 63 pass, 1 fail)
| scenario | metrics |
|---|---|
| touch-playthrough (fail) | map_cur 117, game_state 1, g1x −1, g1x2 1, g1y 1, g1y2 1, mv_dx 1, mv_dy 1 |

Reading:
- After 1200 more frames of drag up (with Interact taps), the player is **still in md1_1, in field mode**. Over the up leg it moved +x/+y, as a drag up should.
- At the end, **gateway 1 straddles the player in x** (x1 left, x2 right) and **both ends are still at +y**: Cloud is just below the md1_2 exit line but did not cross it, after up to 1200 frames of trying.
- Hypotheses (not tested): a wall or solid model between Cloud and the line (in the game, the party and a gate stand at md1_1's far side); a scene that must play first (the field's script may hold the exit until an event, for example Barret's at the gate, has run, and Interact taps alone did not start it); or the gateway's line is out of reach (z), since `fieldZ` is still a hypothesis.
- Every other scenario passed unchanged.

**Stop: three attempts used** (CLAUDE.md). Stretch 2 is reported on #120 with these blockers; PR #197 stays `[WIP]`. Suggested next step for a fresh budget: one diagnostic that measures, during the up leg, whether PosY stops rising (a `change … since` mark partway), whether a message window opens (`dialogState`, #108) and whether field models other than the player move (a scene); then route accordingly.

## Next stretches (route still unknown)
md1_1 → md1_2 → the reactor interior → the first save point. Field IDs and exits come from `nearby()` gateways (#112) and the field ID reader. There is only one slot, so exploration diagnostics have to share the scenario's 8 metrics. If that is too slow, record it on #120 as the owner question on the slot cap.

## #200: diagnostic of stretch 2's blocker (PR #201)
This measures and makes no route attempt. Its budget is 2 Tier 2 runs. Both runs replay PR #197 attempt 3's input exactly: in md1_1 after it loads, wait 30 frames, drag up-left for 2400 frames, then drag up for 1200 frames, with Interact taps 15 of every 20 frames. Mark steps take no frames, so they don't change the input. The touch-playthrough scenario is used on the #200 branch only (`DIAGNOSTIC` in the generator); main keeps stretch 1.

### Run 1 (`e9f45c0`, tier2: 63 pass, 1 fail by design)
Marks at 0, 100, 300 and 700 frames into the up leg.

| scenario | metrics |
|---|---|
| touch-playthrough (fail) | dy_100 0, dy_300 0, dy_700 0, dx_700 0, m1_dx 0, m2_dx 0, dlg 0, mcount 7 |

Reading:
- **No message window is open at the end** (dialogState 0), and the field has 7 models. These are plain reads at the end of the run, so they hold whether or not every wait held.
- PosY and PosX show no change after the 100-frame mark, and field models 1 and 2 show no move over the up leg. **This is ambiguous by itself:** a `change` metric is also 0 when an earlier wait timed out (the script then stops there). Attempt 3 saw +1/+1 over the whole up leg, so if the script ran to the end, Cloud moved only in the first 100 frames of the up leg and then stood still for about 1100 frames with no window open and models 1 and 2 still. That points to a wall or solid obstacle, not a scene.
- Run 2 settles the ambiguity and times the stall.

### Run 2 (`ff81bf4`, tier2: 63 pass, 1 fail by design; last of the budget)
Marks at 0, 20, 40, 60 and 100 frames into the up leg.

| scenario | metrics |
|---|---|
| touch-playthrough (fail) | dy_0 1, dx_0 1, dy_20 1, dy_40 1, dy_60 1, dx_100 0, map_cur 117, game_state 1 |

Reading:
- **The script ran to the end:** PosY and PosX rose over the up leg (dy_0, dx_0 = +1, as in attempt 3). So run 1's zeros are real readings, not a timeout.
- **Cloud stops between 60 and 100 frames into the up leg.** PosY still changes after the 60-frame mark (dy_60 +1), and neither PosY nor PosX changes after the 100-frame mark (run 1: dy_100, dx_700 0; run 2: dx_100 0). The input is the same in both runs, and every earlier part of the chain has repeated exactly in each run so far.
- He then stands still in md1_1 (117), in field mode, for about 1100 frames of drag-up with Interact taps.

### Conclusion (#200)
| hypothesis | verdict |
|---|---|
| (a) a wall or solid model stops Cloud below the line | **supported.** He walks up for 60-100 frames, then stops dead, with no sideways slide. Nothing else changes that the diagnostic could see. |
| (b) a scene holds the exit | **not supported as far as measured.** No message window is open at the end; field models 1 and 2 don't move over the up leg; the mode stays field. Not ruled out: a window that opens and closes mid-leg, or models 3-6 moving. |
| (c) the line is out of reach in z | not tested (`fieldZ` is still a hypothesis). It wouldn't explain Cloud stopping dead. |

**Route suggestion for #120 stretch 2 (a fresh budget there):** at the stall point, gateway 1 straddles Cloud in x with both ends above him (+y) (attempt 3). Something blocks the straight-up drag just short of the line.
- Next, try a short drag up-right, then up-left, from the stall point, with `change … since` signs, to find which way slides past the obstacle.
- If neither moves Cloud, read which field model is nearest above him. #112's `nearby()` model positions as signs would show whether a solid model (for example a party member or the gate) stands in the way.

## #202: probe a way past the obstacle (PR #203)
This measures and makes no route attempt (budget: 2 Tier 2 runs). Input: in md1_1 after it loads, wait 30 frames; drag up-left for 2400 frames (attempt 3's first leg); drag up for 200 frames, which reaches #200's stall (60-100 frames in); then mark `p0`, drag in the probe direction for 600 frames with a mark `p200` 200 frames in; wait 30 frames. Interact taps go 15 of every 20 frames throughout. Branch only (`DIAGNOSTIC`, `PROBE` in the generator).

### Run 1: probe up-right (`3c023c5`, tier2: 64 pass, 0 fail)
| scenario | metrics |
|---|---|
| touch-playthrough | dx_p0 1, dy_p0 1, dy_p200 1, g1x −1, g1x2 −1, g1y 1, map_cur 117, game_state 1 |

Reading:
- **Up-right moves Cloud from the stall point**, +x and +y over the probe, and he is still moving in y after 200 frames of it (dy_p200 +1). It is not a dead end.
- At the end **both of gateway 1's x ends are left of him** (g1x, g1x2 −1; at the stall they straddled him, attempt 3), and its y1 end is still above him (g1y +1). So he slid along the obstacle to the right, past the line's right end, without reaching it in y.
- He stays in md1_1 (117), in field mode.
- So up-right is the wrong way past the obstacle: it goes round to the right of the exit. Run 2 tries up-left.

### Run 2: probe up-left (`b1c8f02`, tier2: 64 pass, 0 fail; last of the budget)
| scenario | metrics |
|---|---|
| touch-playthrough | dx_p0 −1, dy_p0 −1, dy_p200 −1, g1x 1, g1x2 1, g1y 1, map_cur 117, game_state 1 |

Reading:
- **Up-left moves Cloud from the stall point too, but away from the line:** −x and −y over the probe, still moving after 200 frames.
- At the end **both of gateway 1's x ends are right of him** (g1x, g1x2 +1), and y1 is still above him. He went past the line's left end, moving back down in y.
- He stays in md1_1 (117), in field mode.

### Conclusion (#202)
- From #200's stall point, Cloud is **not stuck**: both diagonal drags move him, over the whole probe and still after 200 frames of it. The signs don't show whether he moved every frame.
- **Neither reaches gateway 1's line.** Up-right slides along the obstacle to the right, past the line's right end, with y still rising but below y1. Up-left goes back down (−y) and past the left end.
- So the obstacle spans at least the line's x-range just below it. A straight or diagonal drag from below does not reach the md1_2 exit.
- Hypothesis: screen up-left gives −x/−y here, while screen up gives +x/+y. That is not a simple rotation, but sliding along the obstacle confounds it. Either way, screen directions are a poor guide here, and the route needs world-space feedback.

**Route suggestion for #120 stretch 2 (a fresh budget there):**
- Approach gateway 1 from the side. After run 1's up-right slide (which ends right of the line and still rising in y), drag up, then left, with `compare` signs against gateway 1 to see whether Cloud gets above y1 there.
- Alternatively, read the walkmesh or the nearest solid model at the stall point. That needs new address-table entries, so it is its own issue.
- Not tested: whether gateway 1's line is reachable in z (`fieldZ` is a hypothesis), and whether y2 differs from y1 (only y1 was compared).

## #204: is a field model the obstacle? (PR #205)
This measures and makes no route attempt (budget: 2 Tier 2 runs). Input: in md1_1 after it loads, wait 30 frames; drag up-left for 2400 frames, then up for 200 frames (to #200's stall point, as #202); wait 30 frames. Interact taps go 15 of every 20 frames throughout. Branch only (`DIAGNOSTIC`, `DIAG_RUN` in the generator). The positions of field models 1-6 (`fieldX`/`fieldY` elements 1-6) are hypotheses: #99 confirmed only element 0.

### Run 1: models' y against Cloud (`c03ca4e`, tier2: 64 pass, 0 fail)
| scenario | metrics |
|---|---|
| touch-playthrough | m1y 1, m2y 1, m3y 1, m4y 1, m5y 1, m6y 1, g1y 1, map_cur 117 |

Reading:
- **Every other field model (1-6) is above Cloud in y** at the stall point (PosY greater, raw units). Gateway 1's y1 is above him too (+1, as in #202), and he is still in md1_1 (117), in field mode.
- So Cloud is the lowest model here. This alone doesn't single out an obstacle: run 2 checks which models lie below gateway 1's line, between Cloud and the exit.

### Run 2: models against gateway 1's line (`e0ec4da`, tier2: 64 pass, 0 fail; last of the budget)
| scenario | metrics |
|---|---|
| touch-playthrough | l1 1, l2 1, l3 1, l4 1, l5 −1, l6 −1, g1y2 1, map_cur 117 |

`l<k>` is the sign of gateway 1's y1 minus model k's PosY (>> 12, field units): +1 means the model is below the line.

Reading:
- **Models 1-4 are below the md1_2 line and above Cloud** (run 1): in y they lie between him and the exit. Models 5 and 6 are beyond the line.
- Gateway 1's other end (y2) is above Cloud too (g1y2 +1), so the whole line is above him, as #202 found for y1.
- Their x against the line's ends was not measured (budget), so whether any of models 1-4 stands inside the line's x-range, right in Cloud's way, is open.

### Conclusion (#204)
- Four field models stand in the band between Cloud's stall point and the md1_2 exit line (in y). That fits a **solid model** hypothesis (#200, #202: the obstacle spans the line's x-range just below it): for example party members or an NPC at the exit, which a field-script scene may move. It does not rule out a walkmesh wall.
- Caveats: model positions for k ≥ 1 are address-table hypotheses (#99 confirmed only model 0), and only y was compared.
- **Suggested next step for #120 stretch 2** (needs a fresh budget there; the 3/3 stop stands): read models 1-4's x against gateway 1's x1/x2 (8 metrics fit), and, if one stands in the line's x-range, check whether it is talkable (`fieldTalkOff`, hypothesis) and try Interact while facing it. A field-script scene may need a talk to clear the way.

## Stretch 2, fresh budget (owner, 2026-11-18): attempt 1, a batch of probes
The owner gave stretch 2 a fresh budget of 3 attempts (#120, comment of 2026-11-18) and raised the Tier 2 cap to 128 (PR #206). So attempt 1 batches four probes, each its own scenario booting from `touch-md1-1` (`touch-playthrough` runs first and keeps it; file names sort `touch-p` < `touch-s`). `touch-playthrough` stays stretch 1 and stays green. All input is drag directions (field-drag.js) and Interact taps (15 of every 20 frames). Generated by `probeScenarios()` (`PROBES_ON`).

| scenario | question | metrics |
|---|---|---|
| `touch-s2a-models-x` | which of models 1-4 stands in gateway 1's x-range at #200's stall point (#204's suggested step) | `a<k>` / `b<k>`: sign of x1 / x2 minus model k's x |
| `touch-s2b-window-up-left` | does window 0 open during the up-left leg (taps would close it again, so #200's end read would miss it) | `w_ul`, `w_close`, `map_cur`, `dlg` |
| `touch-s2c-window-up` | the same during the up leg; if so, close it and drag up to the exit | `w_up`, `w_close`, `w_exit`, `map_cur`, `dlg` |
| `touch-s2d-around-right` | a route round the obstacle's right end: stall, up-right 600, up 400, left 1200 | `map_cur`, `dy_u2`, `dx_l`, `dy_l`, `g1x`, `g1x2`, `g1y`, `g1y2` |

A wait that times out stops its script and reports 0 (s2b, s2c), so those probes may fail by design. Model positions for k ≥ 1 are still hypotheses (#99).

### Fresh attempt 1 results (`b89cbc0`, tier2: 65 pass, 3 fail by design)
`touch-playthrough` (stretch 1) passed with the same metrics as before (battle_wait 839, turn1 496, turn2 752, end_wait 482, next_wait 495, match 1).

| scenario | status | metrics |
|---|---|---|
| touch-s2a-models-x | pass | a1 −1, b1 −1; a2 1, b2 1; **a3 −1, b3 1**; a4 −1, b4 −1 |
| touch-s2b-window-up-left | fail (by design) | w_ul 0, w_close 0, map_cur 117, dlg 0 |
| touch-s2c-window-up | fail (by design) | w_up 0, w_close 0, w_exit 0, map_cur 117, dlg 0 |
| touch-s2d-around-right | fail (md1_2 not reached) | dy_u2 1, dx_l −1, dy_l 1, g1x −1, g1x2 −1, g1y 1, g1y2 1, map_cur 117 |

Reading:
- **Model 3 is the only one of models 1-4 inside gateway 1's x-range** (x1 < its x < x2). Model 2 is left of the line, and models 1 and 4 are right of it. With #204, model 3 stands between Cloud's stall point and the exit line, in both x and y. (Model positions for k ≥ 1 are still hypotheses.)
- **No message window opens** during 2400 frames of up-left or 1200 frames of up with Interact taps. So dragging up into the obstacle and tapping Interact starts no talk.
- Round the right end: after the up-right slide, 400 frames up keep raising PosY, and the left drag moves Cloud left and still up. He ends right of the whole line and still below it (both ends +y). This route doesn't reach the line in 2200 frames.

## Stretch 2, fresh attempt 2: talk to model 3 facing other ways
Six probes replace attempt 1's, again booting from `touch-md1-1` with `touch-playthrough` left as stretch 1:
- `touch-s2f-talk-{up-left,up-right,left,right,still}`: segment `touch-2-stall`, then Interact taps while dragging that way (or with no drag), until window 0 opens (`w_talk`, 600 frames). If it opens: taps until it closes (`w_close`), then drag up until the field ID leaves md1_1 (`w_exit`), and check md1_2.
- `touch-s2e-models-still`: after the stall, 600 frames with no input. Do models 1-4 move (`dy1..dy4`, `dx3`), which would mean a scene is running? Which side of Cloud is model 3 (`c3x`)? `dxc` checks that Cloud stays put.

### Fresh attempt 2 results (`aa67516`, tier2: 65 pass, 5 fail by design)
`touch-playthrough` passed unchanged.

| scenario | status | metrics |
|---|---|---|
| touch-s2e-models-still | pass | c3x 1, dy1 0, dy2 0, dy3 0, dy4 0, dx3 0, dxc 0, map_cur 117 |
| touch-s2f-talk-{up-left,up-right,left,right,still} | fail (no window) | w_talk 0, w_close 0, w_exit 0, map_cur 117, dlg 0 (all five) |

Reading:
- **No message window opens** in 600 frames of Interact taps facing up-left, up-right, left or right, or with no drag. With attempt 1 (up-left, up), Interact at the stall point starts no talk in any direction.
- **Models 1-4 don't move** during 600 still frames, and Cloud stays put: no scene is running at the stall. Model 3 (the one in the line's x-range) is to Cloud's right.
- So the way past is not a talk at the stall. Left: a scene trigger elsewhere in md1_1 that the route never crossed, or a walkmesh route not yet tried.

## Stretch 2, fresh attempt 3 (last): route sweeps over md1_1
Eight sweeps (`touch-s2g-sweep-*`) replace attempt 2's probes. Each boots from `touch-md1-1`, waits 30 frames, marks `go`, then drags with Interact taps: up 2400; up-right 2400; right 1200 then up 1200; from the stall right 300 then up 900, or left 300 then up 900; from the stall down 200, right 600, up 900, left 600; up-left 1200, up 600, right 900, up 600; and from the stall **running** (a drag past RUN_DISTANCE adds Cross, as field-drag.js does) up 600, up-right 300, up-left 300. Each checks for md1_2 at the end. Metrics: `map_cur`; `dy1..dy4` and `dx3`, the field models' moves since `go` (a scene started); `cy`, Cloud's PosY since `go`; `dlg`.

### Fresh attempt 3 results (`2916822`, tier2: 64 pass, 8 fail; last of the fresh budget)
`touch-playthrough` passed unchanged.

| sweep | map_cur | cy | dy1 dy2 dy3 dy4 dx3 | dlg |
|---|---|---|---|---|
| up 2400 | 117 | 1 | 0 0 0 0 0 | 0 |
| up-right 2400 | 117 | 1 | 0 0 0 0 0 | 0 |
| right 1200, up 1200 | 117 | 1 | 0 0 0 0 0 | 0 |
| stall, right 300, up 900 | 117 | 1 | 0 0 0 0 0 | 0 |
| stall, left 300, up 900 | 117 | 1 | 0 0 0 0 0 | 0 |
| stall, down 200, right 600, up 900, left 600 | 117 | 1 | 0 0 0 0 0 | 0 |
| stall, run up 600, up-right 300, up-left 300 | 117 | 1 | 0 0 0 0 0 | 0 |
| up-left 1200, up 600, right 900, up 600 | **116** | 1 | −1 1 1 1 1 | 0 |

Reading:
- **No sweep reaches md1_2.** In md1_1, models 1-4 never move and no window opens, from the entry or from the stall, walking or running.
- The up-left, up, right, up sweep ends in **md1stin (116)**: it crossed gateway 0 back. Its model signs come from md1stin's models, so they say nothing about md1_1.
- **Stop (fresh budget 3/3).** Six attempts over two budgets, plus three measurement-only issues (#200, #202, #204), haven't found the way to md1_2. What is known: model 3 stands in the exit line's x-range, between the stall point and the line. Nothing in md1_1 reacts to Interact at the stall or along these sweeps. No scene runs.
- **No touch action is shown to be missing.** Every stretch-2 input is a walk or run drag plus Interact, which is all the classic pad does in a field without a menu. The blocker is route knowledge (a trigger or path not found), not a touch action.

## Stretch 2, owner-hint attempt (owner, 2026-11-23): talk to a party member
The owner's hint, from memory and so a hypothesis: in md1_1 the way to md1_2 opens after talking to a party member (Biggs, else Jessie). If this fails, stretch 2 gets a third budget of 3 attempts that reads md1_1's line triggers and walkmesh instead of more sweeps.

Why it is worth a fresh look after "no talk at the stall": fresh attempts 1-3 watched only message window 0 and pressed Interact wherever Cloud stopped. Since then #237 confirmed the talk rule (`fieldTalkOff`, `fieldTalkRange`, `fieldSolidRange`, format 2's `near`), and #224 found messages that open in window 1.

The eight sweeps (`touch-s2g-*`) are replaced by ten probes (`hintScenarios()`), all booting from `touch-md1-1`; `touch-playthrough` stays stretch 1. Memory comes from the address table: windows 0-3 (`DIALOG_STATE_ENTRIES`), and element k of `fieldX`, `fieldY`, `fieldTalkRange`, `fieldTalkOff`, plus the player's `fieldSolidRange`.

| scenario | question | metrics |
|---|---|---|
| `touch-s2h-info-entry` | at md1_1's entry: is any of models 1-4 talkable (TalkOff) and in talk range | `off1..off4` (raw), `n1..n4` (near sign; −1 within) |
| `touch-s2h-info-stall` | the same at #200's stall point | the same |
| `touch-s2h-talk-{right,up-right,up,up-left,left,still}` | from the stall, Interact taps facing that way (or no drag): does **window 1** open? If so, close it and drag up to the exit | `w1_open`, `w1_close`, `exit`, `map_cur`, `n1..n4` at the end |
| `touch-s2h-talk-{r150,l150}-up` | the same after a 150-frame step right / left (model 3 is to Cloud's right) | the same |

A wait that times out stops its script and reports 0. md1_2 is the only end check, so the talk probes fail by design unless one reaches it.

### Owner-hint attempt results (`5035cc4`, tier2: 109 pass, 2 fail, 8 error)
`touch-playthrough` (stretch 1) passed with the same metrics as before (battle_wait 839, turn1 496, turn2 752, end_wait 482, next_wait 495, match 1).

| scenario | status | metrics |
|---|---|---|
| touch-s2h-info-entry | fail (by design) | off1 **1**, off2 0, off3 0, off4 0; n1 1, n2 1, n3 1, n4 1 |
| touch-s2h-info-stall | fail (by design) | off1 **1**, off2 0, off3 0, off4 0; n1 1, n2 1, n3 1, n4 1 |
| touch-s2h-talk-* (all 8) | **error** | none (not run, see below) |

Reading:
- **Models 2, 3 and 4 are talkable** (TalkOff 0); model 1 is not (TalkOff 1), at the entry and at the stall alike.
- **No model is within talk range** (ground distance ≥ TalkRange_k + the player's SolidRange) at the entry or at the stall. So every Interact press at the stall in fresh attempts 1-3 could not have started a talk under the confirmed rule (#237), whichever window it would open. The hint is not tested yet: Cloud has to be brought into range of model 2, 3 or 4 first.
- **The talk probes were most likely never started: the run hit Tier 2's time deadline.** `runner/tier2.js` stops starting scenarios after 1140 s (`--deadline-s`, under the sandbox's 1200 s limit) and reports the rest as `error`. The eval step ran 1149 s (04:50:21 to 05:09:30), and the eight errors are exactly the last eight scenarios in file order. A scenario fault isn't ruled out from this run alone, but the same steps load and pass every Tier 1 check. Tier 2's wall-clock budget, not the 128-slot cap, now limits how many probes a run can carry; main's own ~109 scenarios already take most of it.

**Next (cheap, few scenarios):** one probe at the stall that brackets how far out of range models 2-4 are, with `near` checks at several `plus` values (for example model 3 at +32, +64, +128, +256 and models 2 and 4 at +64, +256), then a walk towards the nearest talkable model (model 3 is right of Cloud and above him) with Interact taps, watching window 1 and the near sign. Keep each push to two or three probe scenarios because of the time budget.

### Owner-hint attempt, run 2 results (`0b3d215`, tier2: 110 pass, 3 fail)
`touch-playthrough` (stretch 1) passed unchanged. The eval step took 14.5 min with 113 scenarios, and nothing hit the deadline.

| scenario | status | metrics |
|---|---|---|
| touch-s2i-a-stall | pass | map_cur 117 (snapshot `touch-stall` kept) |
| touch-s2i-b-range | fail (by design) | n3p32 1, n3p64 1, n3p128 1, n3p256 1; n2p64 1, n2p256 1; n4p64 1, n4p256 1 |
| touch-s2i-walk-up-right | fail | w1_open 0 (timeout), so every later value is 0; map_cur 117 |
| touch-s2i-walk-right-up | fail | the same |

Reading:
- The kept snapshot chains: the other three probes booted from `touch-stall`.
- At the stall, **models 2, 3 and 4 are each more than 256 field units beyond talk range** (TalkRange_k + SolidRange_0 + 256).
- Neither walk towards model 3 (up-right with Interact taps, or right 150 and then up) opened window 1 within 900 frames. The timeout zeroed the end checks, so it is not known where the walks ended or whether they came closer.

### Owner-hint attempt, run 3 plan (`touch-s2i-*`)
`touch-s2i-a-stall` stays. The range probe and the two waiting walks are replaced:
- `touch-s2i-b-axis-3`: the sign of |model 3 − Cloud| along PosX and along PosY, minus 256, 512, 1024 and 2048 field units. A `near` check with the other coordinate set to Cloud's own gives one axis only.
- `touch-s2i-c-axis-24`: the same for models 2 and 4, at 512 and 2048.
- `touch-s2i-walk-right-300` and `touch-s2i-walk-up-right-300`: from the stall, drag with Interact taps for 300 frames, then 30 still frames. There is **no wait**, so nothing can zero the end values. Metrics:
  - n3, n3p256 and n3p1024;
  - raw w0 and w1;
  - cx and cy, the sign of Cloud's PosX and PosY change;
  - map_cur.

What it decides:
- A walk whose n3 bracket falls below the stall's (for example n3p256 −1) is heading into range. The next run lengthens that walk and taps until window 1 opens.
- If neither walk moves Cloud closer (cx or cy 0, or the brackets unchanged), the way to model 3 is walled. Use the axis brackets to try a route round.
- If nothing works, the hint attempt ends and the owner's third budget (line triggers and walkmesh) starts.

### Owner-hint attempt, run 3 results (`520b9ab`, tier2: 110 pass, 4 fail; the fails are probes)
`touch-playthrough` (stretch 1) passed unchanged. `touch-s2i-a-stall` passed (map_cur 117).

Axis brackets at the stall (sign of |model k − Cloud| along one axis minus n field units):

| model | ax | ay | \|Δx\| | \|Δy\| |
|---|---|---|---|---|
| 3 | 256 −, 512 −, 1024 −, 2048 − | 256 +, 512 +, 1024 +, 2048 − | < 256 | 1024–2048 |
| 2 | 512 −, 2048 − | 512 +, 2048 − | < 512 | 512–2048 |
| 4 | 512 −, 2048 − | 512 +, 2048 − | < 512 | 512–2048 |

Fixed walks from the stall (Interact taps, 300 frames, then 30 still; no wait):

| walk | cx | cy | n3 | n3p256 | n3p1024 | w0 | w1 | map_cur |
|---|---|---|---|---|---|---|---|---|
| right 300 | +1 | −1 | 1 | 1 | 1 | 0 | 0 | 117 |
| up-right 300 | +1 | +1 | 1 | 1 | **−1** | 0 | 0 | 117 |

Reading:
- **Model 3 is almost straight along PosY from the stall** (x within 256, y 1024–2048). Models 2 and 4 are in the same band.
- **Up-right closes in on model 3**: after 300 frames it is within TalkRange + SolidRange + 1024, but not + 256. Right moves Cloud −y and away. So model 3 lies on Cloud's +y side.
- Up-right also moves Cloud +x, so a longer up-right walk may drift past model 3 in x. Up or up-left may hold x better (md1_1's pad-to-axis mapping is not measured for those).
- No window was open at the end of either walk.

### Owner-hint attempt, run 4 plan (`touch-s2i-go-*`)
The axis probes and run 3's walks are removed (definitions in `520b9ab`); `touch-s2i-a-stall` stays. Five fixed walks from the stall: up-right 450 and 600, up 300 and 450, up-left 300. Each drags with **no Interact** for that time, then 10 still frames, Interact for 4 frames, and 40 still frames. Nothing waits on a condition. Metrics: n3, n3p256, ax3_256, ay3_256, raw w0 and w1, cx, cy.

What it decides:
- **A walk ends in range (n3 −1) and a window reads 6:** model 3's talk opens. Next, press through it and drag up to the exit, as the owner's hint expects.
- **In range but no window:** the hint fails for model 3. Try models 2 and 4 the same way, or start the third budget (line triggers and walkmesh).
- **Not in range:** the per-axis signs show which leg to add (x within 256 and y within 256 means close).

### Owner-hint attempt, run 4 results (`5190ebf`, tier2 run 464: 110 pass, 5 fail; the fails are the walks, md1_2 not reached by design)
Recorded 2026-11-24 from the `eval` job log. `touch-playthrough` (stretch 1) and `touch-s2i-a-stall` (map_cur 117) passed unchanged. Eval step 10.1 min.

| walk | cx | cy | n3 | n3p256 | ax3_256 | ay3_256 | w0 | w1 |
|---|---|---|---|---|---|---|---|---|
| up 300 | 0 | 0 | 1 | 1 | −1 | +1 | 0 | 0 |
| up 450 | 0 | 0 | 1 | 1 | −1 | +1 | 0 | 0 |
| up-left 300 | −1 | −1 | 1 | 1 | −1 | +1 | 0 | 0 |
| up-right 450 | +1 | +1 | 1 | 1 | **+1** | **−1** | 0 | 0 |
| up-right 600 | +1 | +1 | 1 | 1 | +1 | −1 | 0 | 0 |

Reading:
- **Up does not move Cloud at all from the stall** (cx, cy 0): a wall, most likely.
- Up-left moves him −x −y, away from model 3 (which is on his +y side).
- **Up-right lines Cloud up with model 3 along PosY** (Δy within 256) but carries him more than 256 past it along PosX, and he stays beyond TalkRange + SolidRange + 256. 450 and 600 frames give the same signs, so he may stall there as well (a hypothesis).
- No window was open after any walk.

### Owner-hint attempt, run 5 plan (`touch-s2i-go-*`, two legs)
The run 4 walks are replaced by five two-leg routes from the stall: up-right, then a correcting leg back along −x. The right drag moved Cloud +x −y (run 3), so left is taken to move −x +y (inferred, not measured in md1_1).

| route | legs |
|---|---|
| ur450-l60 / l120 / l200 | up-right 450, then left 60 / 120 / 200 |
| ur600-l120 | up-right 600, then left 120 |
| ur450-ul100 | up-right 450, then up-left 100 |

Each leg is dragged with no Interact, then 10 still frames, Interact for 4 frames, and 40 still frames. No step waits on a condition. Metrics: n3, n3p256, ax3_256, ay3_256, w0, w1, and **sx3, sy3** (the sign of model 3's PosX / PosY minus Cloud's), which take the place of cx and cy, so the side of any remaining gap is known.

What it decides:
- **n3 −1 and a window at 6:** model 3's talk opened. Next, press through it and drag up to the exit.
- **n3 −1 and no window:** in range but no talk (facing, or no talk at this progress value). Try models 2 and 4, or start the third budget (line triggers and walkmesh).
- **n3 +1:** the sides show which way the gap is. One more corrective run at most; if model 3 still can't be reached, the hint attempt ends and the third budget (walkmesh-aware routing, which #168 also needs) starts.

### Owner-hint attempt, run 5 results (`3df6efc`, tier2 run 475: 116 pass, 5 fail; the fails are the routes)
Recorded 2026-11-24 from the `eval` job log. `touch-playthrough` (stretch 1) and `touch-s2i-a-stall` passed unchanged. Eval step 12.1 min, with main's scenarios included.

All five routes (up-right 450 then left 60, 120 or 200; up-right 600 then left 120; up-right 450 then up-left 100) gave **identical** values: n3 +1, n3p256 +1, ax3_256 +1, ay3_256 −1, **sx3 −1, sy3 +1**, w0 0, w1 0.

Reading:
- After up-right, model 3 lies on Cloud's −x side, more than 256 away along PosX and within 256 along PosY. That matches run 4.
- The correcting leg changes nothing, at any length or direction. Left 60 and left 200 end with the same signs, and so does up-left 100. Up-right 450 and 600 already agreed in run 4. So **Cloud is pinned after up-right**, most likely against walkmesh edges, and no pad leg from there closes the x gap. This is a hypothesis: no position was reported.
- No window opened.

### Conclusion of the owner-hint attempt (2026-11-24)
Model 3 (and models 2 and 4, in the same band, run 3) can't be brought into talk range with straight or two-leg pad walks from the stall. Up is walled, up-left and right move away, and up-right pins Cloud more than 256 short along x. So the hint (talk to a party member) is **not tested**: the talk can't be reached by these walks. It is not refuted either.

**Next: the owner's third budget** (owner, 2026-11-23: "a third budget reads md1_1's line triggers and walkmesh"). Plan for its attempt 1:
- Inside the sandbox, read md1_1's walkmesh triangles and gateway/line triggers from field memory (addresses from the decomp, reference only). Search a path on the mesh from Cloud's position to (a) the md1_2 gateway line and (b) a point within model 3's talk range.
- Report **only** the pad legs (direction and frames), the path's triangle count and pass/fail. No mesh coordinates leave.
- If an off-device search is too much for one attempt, start smaller: report which neighbour triangle each of the stall triangle's three edges leads to (−1 for a wall). That is enough to choose legs by hand.
- #168 (blocked) needs the same routing for mds7st1, so build it once in a reusable runner module.

## Third budget (owner, 2026-11-23): route over md1_1's walkmesh

### Attempt 1 (2026-11-24): the format 2 `route` step
Blind pad sweeps can't tell a wall from a lock, and they can't steer round corners. So the sandbox now does the routing itself. A new script step, `{ "route": { "to": { "gateway": k } | { "model": k }, "timeout": n, "report": {...}, "leg": [...] } }`, works in three parts:
- `semantic/walkmesh.js` (pure, synced to `runner/semantic/` and `web/js/semantic/`) reads the walkmesh, adjacency and locks, finds a triangle path (A*), and picks pad directions;
- `runner/route.js` runs the closed loop. Each frame it reads Cloud's triangle and position, steers at the next portal midpoint (or at the goal in the last triangle), presses one of the 8 pad directions, and re-plans if Cloud leaves the path;
- it stops when the goal is reached, after 60 frames without moving (stuck), on leaving field mode (a random battle, say), or at the timeout.

**Only numbers leave:**
- the outcome code;
- the path length in triangles with and without blocked accesses (`path`, `free`);
- the locked-triangle count;
- frames;
- the pad legs, packed as code × 10000 + frames.

The emulator is deterministic, so a reported leg list replays exactly as ordinary drags from the same snapshot. That is how the playthrough will use it: touch-layer drags only.

**Layout (reference only, no code):** Xeeynamo/ff7-decomp@33ce78c94021b2e1705785347da58a2ca30ba705.
- `src/field/field_private.h`: `FieldWalkmesh` is a u16 triangle count and a u16 pad, then count × 3 SVECTOR (s16 x, y, z, pad), then count × `FieldWalkmeshAccess` (3 × s16, −1 is a wall). `D_8009A044` is a `FieldWalkmesh**`.
- `src/field/field_loop.c` and `config/symbols.field.us.txt`: `g_WalkmeshTriangles` (0x800E4274) is the vertex data, and `g_WalkmeshAccesses` (0x80114458) follows it. The reader requires both pointers to agree with the header's, or it reports no walkmesh.
- `src/field/field_entity.c`:
  - `FieldEntityWalkmeshCross`: a point is inside when all three edge cross products are ≥ 0, and edge k (vertex k → k+1) leads to access k. A set bit `access` in `g_FieldState.blockedAccesses` (IDLCK) also stops the move.
  - `FieldEntityMovementUpdate`: the pad sets MoveDir to up 0, up-left 32, left 64, …, up-right 224, then adds `FieldTriggers.controlDirection`.
  - `FieldEntityMove`: the player stops dead on contact with a solid model, and slides along walkmesh edges.
- `include/game.h`: `FieldState.blockedAccesses` is at +0xB2 (64 bytes) of 0x8009ABF4 (offsets counted from the struct; `modelCount` at +0x28 checks the count). `FieldTriggers.controlDirection` is at +0x09, and `FieldEntity.PosI` (the triangle a model stands in) at +0x72.

**Probes (Tier 2):** these replace the s2i hint probes and the stall segment. All boot from `touch-md1-1`.
- `touch-s2r-gw1`: route to gateway 1 (md1_2). `path` = 0 with `free` > 0 means IDLCK locks close the way.
- `touch-s2r-m2`, `-m3`, `-m4`: route to the talk range of models 2, 3 and 4, then one Interact press. `w0` and `w1` show whether a message opened.
- `touch-s2r-m3-gw1`: route to model 3, tap Interact through any message, then route to gateway 1. Compare `locked_g` with s2r-gw1's `locked`: did the talk unlock triangles?

Untested hypotheses: the field updates the player every frame (closed-loop steering doesn't depend on it), and the md1_1 snapshot is settled with the walkmesh loaded.

**Run 1 of attempt 1 (`832691f`; tier2-eval 45485806546, eval took 19 min): no route data.** 110 pass, 0 fail, 13 error. The sandbox stopped starting scenarios at its deadline, after `save-boot-7h`. The 13 cut were everything from `save-boot-8-world-midgar` on, including `touch-playthrough` and all five `touch-s2r-*` probes, so none of them ran. Recent tier2-eval runs on main took 13 to 20 minutes for the same set, so runner speed varies a lot. This run was on the slow side; whether the new step costs anything before the touch scenarios is unknown. It isn't counted as an attempt: there is no result. Next: let the next push's run report them. If the deadline cuts them again, trim probes (s2r-m2 and s2r-m4 first), because the sandbox time limit is a protected path.

**Run 2 of attempt 1 (`483bc41`; tier2-eval 45492271606, eval took 12 min): route data.** 121 pass, 2 fail (`touch-s2r-gw1` and `touch-s2r-m3-gw1`, whose md1_2 end check fails while the way is shut), 0 error. `touch-playthrough` passes.

| probe | outcome | other metrics |
|---|---|---|
| touch-s2r-gw1 | 2 stuck | path 7, free 7, locked 0, 406 frames, 12 legs (first: right 14, down-right 8) |
| touch-s2r-m2 | 2 stuck | 400 frames, 11 legs; after one Interact press, w0 0, **w1 2** |
| touch-s2r-m3 | 2 stuck | 400 frames, 12 legs; after one Interact press, w0 0, **w1 2** |
| touch-s2r-m4 | **1 reached** | 302 frames, 11 legs; after one Interact press, w0 0, w1 0 |
| touch-s2r-m3-gw1 | out_m 2 stuck, out_g 2 stuck | to gateway 1: path 2, free 2, locked 0, 60 frames (stuck at once); still md1_1 |

What this says (measurements, then hypotheses):
- **The walkmesh reader works on the real disc** (no outcome 5), and **nothing is locked** (`locked` 0, `path` = `free`). So IDLCK doesn't close the exit.
- All routes share their first legs and stall after 340 to 400 frames. After the model 3 attempt, Cloud stands **2 triangles from gateway 1**. Hypothesis: a solid model stops him. FieldEntityMove stops the player dead on solid contact, and the stall is in the band where earlier probes found models 1-4.
- Model 4's talk range **is reachable** (first time any talkable model was reached). One Interact press there, at the route's last heading, opened no window.
- After the stalls near models 2 and 3, one press left **window 1 in state 2 (text typing)**: a talk started. Which model answered isn't known.
- The route to the gateway after model 3 stalled at once (60 frames). The 400 frames of fixed taps probably didn't finish the message (Cloud can't move while it is open), or a scene held him.
- Counted as attempt 1 of the third budget.

### Attempt 2 (2026-11-25): talk through the message, then exit with detours
The route step gains three options (Tier 1: `runner/test/unit/route.test.js`, with a toy blocker and a toy talker whose message clears it):
- `talk: n` (model goals): after the route ends reached or stuck, face the model (hold the pad towards it) with Interact taps until a window 0-3 opens. Then press Interact whenever a window waits (state 6) until all are closed for 30 frames. It reports `talk`, `talked` and `window`.
- `detour: n`: on a stall, sidestep 24 frames at 90° (right first, then alternating), go 16 frames on, and re-plan. It reports `detours`, plus `block`, the model in solid contact at the last stall (index + 1).
- `patience: n`: still frames before a stall (default 60), so a scene after a talk can play out.

Probes `touch-s2r-talk-m2`, `-m3`, `-m4` replace attempt 1's five, which keeps the Tier 2 time down. Each routes to model k with up to 6 detours, then talks (up to 1200 frames), then routes to gateway 1 with patience 600 and 6 detours. The end check is md1_2. Metrics: `out_m`, `talk`, `talked`, `win`, `out_g`, `det_g`, `block_g`, `map_cur`.

How to read the result:
- **md1_2 reached:** that talk opens the way. Next: report the legs (a `legFrom` probe) and write stretch 2 into `touch-playthrough`. A talk is a tap on Interact facing the model, so it is a touch-layer action.
- **talk > 0, talked > 0, out_g 2 with block_g = k:** the talk ran but model k still blocks. Try a talk to k, or more detours.
- **talk 0:** no window opened. Facing or reach is the problem.
- **talked 0:** the message didn't close: a choice window or a long scene. Look at `win`.

### Attempt 2 results (`f9c0ff5`; tier2-eval 45549628796, eval 12.1 min): 118 pass, 3 fail (the probes), 0 error
Recorded 2026-11-25 from the `eval` job log. `touch-playthrough` (stretch 1) passes unchanged.

| probe | out_m | talk | talked | win | out_g | det_g | block_g | map_cur |
|---|---|---|---|---|---|---|---|---|
| touch-s2r-talk-m2 | 2 stuck | 1 | 37 | 2 | **3 timeout** | 4 | 0 | 117 |
| touch-s2r-talk-m3 | 2 stuck | 1 | 37 | 2 | **3 timeout** | 4 | 0 | 117 |
| touch-s2r-talk-m4 | 1 reached | 0 | 0 | 0 | **3 timeout** | 4 | 0 | 117 |

Reading:
- **m2 and m3 are the same run in effect:** the route stalls at the same point, and window 1 is already open when the talk phase starts (`talk` 1 means the first frame). So the window was opened by reaching that point (or by the stall), not by a facing press. It closed within about 7 frames of pressing (talked 37 = 30 closed frames + ~7). Hypothesis: a touch or line trigger there runs a short message.
- **m4's talk range is reached, but 1200 frames of facing and tapping open nothing.** Model 4 has no talk at this point of the story, or facing is wrong.
- **Every gateway route times out**, whatever came before, after only 4 sidesteps: 4 stalls of 600 still frames plus sidesteps and walking fill the 3000 frames. At the last stall **no model is in solid contact** (block_g 0). So what holds Cloud short of md1_2 is not a solid model as far as `blockingModel` sees (it skips models more than the talk height apart), and not a lock (attempt 1: locked 0).
- Remaining hypotheses: (a) a window or scene holds Cloud during the gateway route, and nothing presses through it (the route step pressed no buttons); (b) a model at another height (the gate, say) blocks him and `blockingModel` skips it; (c) a walkmesh edge the steering slides along without passing.
- Counted as attempt 2 of the third budget.

### Attempt 3 (last of the third budget): nudge each stall, and say why it stalled
The route step gains `nudge: n`. On each new stall point, before any sidestep: if a window is open, press Interact through it; otherwise hold the last direction and tap Interact for up to n frames, and press through any window that opens. Once per stall point; the next stall there goes on to the sidesteps. New reports, numbers only:
- `opened`: windows the nudges pressed through;
- `wstall`: the window open at the last stall (index + 1), which tests (a);
- `near`: the nearest other model within 256 at the last stall, at any height and solid or not (index + 1), which tests (b) against `block`;
- `remain`: triangles from the end position to the gateway (1 = in a gateway triangle), which shows how far short Cloud ends.

Probes (they replace attempt 2's three; m2 and m3 were the same run, and m4 adds nothing to the gateway leg):
- `touch-s2r3-gw`: route straight to gateway 1 with nudges (6000 frames, patience 120, nudge 300, 6 sidesteps).
- `touch-s2r3-m3-gw`: attempt 2's model 3 route and talk, then the same gateway route.

Tier 1: `runner/test/unit/route.test.js` gains a toy blocker that talks (a nudge opens its message and it steps away), a window already open at a stall, and a quiet blocker (one 60-frame nudge, then stuck).

How to read the result:
- **md1_2 reached:** the nudge opens the way. Next: replay the legs as drags plus Interact taps in `touch-playthrough` (the legs carry no button field, so the Interact taps of a nudge need their own leg probe or a fixed tap pattern).
- **opened > 0, still timeout:** a message held Cloud and pressing through it was not enough; `remain` and `near` say where he ends.
- **wstall 0, near k, block_g 0:** model k is near at a different height: hypothesis (b).
- **wstall 0, near 0:** nothing near: hypothesis (c), a walkmesh edge. `remain` says how many triangles short.

If md1_2 isn't reached, the third budget is spent: report on #120 with these readings and stop.

### Attempt 3 results (`039db47`; tier2-eval 45617447865, eval 11.8 min): 118 pass, 2 fail (the probes), 0 error
Recorded 2026-11-25. `touch-playthrough` (stretch 1) passes unchanged.

| probe | out_g | det_g | opened | wstall | remain | near | block_g | map_cur |
|---|---|---|---|---|---|---|---|---|
| touch-s2r3-gw | 2 stuck | 6 | 1 | **3** (window 2) | 2 | 3 (model 2) | 0 | 117 |
| touch-s2r3-m3-gw | 2 stuck | 6 | 1 | **2** (window 1) | 2 | 3 (model 2) | 0 | 117 |

Reading:
- With patience 120, the routes now end **stuck** after all 6 sidesteps rather than timing out. Cloud ends **2 triangles from gateway 1**, as in attempt 1.
- **A message window is open at the last stall in both probes**: window 2 on the direct route, and window 1 after the talk to model 3. The nudge at one stall point opened and pressed through one window (`opened` 1). The window open at the last stall was not pressed through, because the nudge runs once per point and that point had already been nudged. Its state is not reported, so it is unknown whether it was waiting for Circle (state 6) or still typing (state 2, which attempt 1 saw). Either way, nothing pressed it at that point.
- **Model 2 is the nearest model** (within 256 at any height) and is not in solid contact (block 0). So Cloud is held by a message and not by a solid model. Model 2 (a party member, by #237's reading) talks when Cloud comes near it, with no button press.
- Hypothesis (a) is **supported**: a window or scene holds Cloud. Hypothesis (b), a model at another height, is not supported (block 0, and near is model 2, which talks). Hypothesis (c), a walkmesh edge, isn't needed to explain the stall.

### Third budget: spent (3 of 3)
md1_2 was not reached. What the three attempts established, with no coordinates leaving:
- md1_1's walkmesh reads correctly. The path to gateway 1 has 7 triangles and none is locked.
- Every route stalls 2 triangles short of gateway 1, beside model 2, while a message window is open. The nudges pressed one window through, and a window was open again at the last stall.
- Talks to models 2 and 3 open window 1 at once and it closes after pressing through, but the way to the gateway stays shut. Model 4 doesn't talk.

Suggested next step (needs a fresh budget, so an owner decision): a scene-driving route. On every stall, poll all four windows every frame for up to ~2000 frames, pressing Circle whenever any is at state 6, and report each window's state and how long each stays open. Then re-route. If the scene is a sequence of messages with pauses (party members talking at the gate), the route must ride it out rather than nudge once. Also report the field script's "player can move" flag, if one can be found in the decomp, to tell a scene lock from a message.

## Budget 4 (owner, 2026-11-26): scene-driving route

**Inputs.** The owner approved a fourth budget of 3 attempts, and confirmed that Cloud's naming screen comes in md1_1's gate scene. Agent research (#120 comment, public walkthroughs; source claims only) says md1_1 is the Sector 1 gate scene: a conversation with Biggs and Jessie, then the naming screen, then the door opens.

**Decomp reading (reference only, Xeeynamo/ff7-decomp@33ce78c, no code copied).**
- `src/main/110B8.c`: in `GAMESTATE_MENU`, the main loop dispatches on `g_FieldState.eventCmd`, and `EVTCMD_CHAR_NAME_ENTRY` (6) calls `HandleNameMenu`.
- `src/main/1F6B4.c`: `HandleNameMenu` loads `YAMA_NAMEMENU` with the static `LoadMenuOvl`, not `SysMenuLoadMenuFileById`. So **`menuOverlay` does not change for the naming screen**. Watching it, as first planned, would miss the screen.
- `include/game.h`: `FieldState.eventCmd` is the u8 at +0x01 of `g_FieldState` (0x8009ABF4). New address-table entry `fieldEventCmd` (0x8009ABF5, hypothesis).
- NAMEMENU itself is not decompiled, so which press confirms the default name is unknown.

**Attempt 1 (`5fe7d01`).** The route step gets `scene` and `naming` (runner/route.js):
- while a window is open, or the game is out of field mode, it stops steering;
- it presses Interact whenever a window waits (state 6);
- on the naming screen it presses the `naming` groups in turn, each held 4 frames, one every 30;
- when every window has been closed in field mode for 90 frames, it reads the walkmesh again and re-plans.

New reports: `scenes`, `wmask`, `named`, `nleft`, `smode`, `evt`. Three probes from `touch-md1-1` replace the third budget's two:

| probe | naming plan | first |
|---|---|---|
| `touch-s2s-gw-c` | Circle | gateway route |
| `touch-s2s-gw-sc` | Start, then Circle | gateway route |
| `touch-s2s-m3-gw-sc` | Start, then Circle | talk to model 3, then gateway route |

What each result means:
- `named` > 0 and `nleft` > 0 means the plan confirmed the name. That press becomes the touch layer's naming action, filed as its own issue before the playthrough uses it, per the owner's stop condition.
- `named` 0 with `smode` 5 means `fieldEventCmd` is wrong (see `evt`).

### Attempt 1 results (`241ef06`; tier2-eval 45758243678, two shards): 124 pass, 3 fail (the probes), 0 error

Stretch 1 (`touch-playthrough`) is unchanged: battle_wait 839, turn1 496, t1_target 1, t1_done 1, turn2 752, end_wait 482, next_wait 495, match 1.

| probe | out_g | scenes | wmask | named | nleft | smode | evt | remain |
|---|---|---|---|---|---|---|---|---|
| `touch-s2s-gw-c` | 3 (timeout) | 3 | 6 | 0 | 0 | 0 | 0 | 2 |
| `touch-s2s-gw-sc` | 3 | 3 | 6 | 0 | 0 | 0 | 0 | 2 |
| `touch-s2s-m3-gw-sc` | 3 | 3 | 6 | 0 | 0 | 0 | 0 | 2 |

- All three are identical, so the model 3 talk first changes nothing.
- Three drives of up to 3000 frames used the whole 9000-frame timeout, so in each drive windows 1 and 2 never all closed (the drive ends only after 90 closed frames). The game never left field mode (`smode` 0), and the naming screen was never seen.
- **Reading (hypothesis):** the drive pressed Interact only in state 6. `field_dialog.c` (reference only) also waits for Circle in states 4 (wait row), 11 (pause scroll until ok), 13 (pause until ok) and 14 (wait next window). The semantic layer already lists them (`addresses.js` `WINDOW_WAITING_STATES`), but the route used 6 alone. A two-speaker scene in windows 1 and 2 waiting in 14 or 13 would hold exactly like this.

### Attempt 2 (2026-11-26): press on every waiting state, and report which state holds

- `semantic/walkmesh.js`: `ROUTE_WATCH.windowWaitingStates` = [4, 6, 11, 13, 14] (a Tier 1 test keeps it equal to `WINDOW_WAITING_STATES`); `windowWaiting()` uses it. This also changes the talk phase and nudges, which use the same check.
- New route reports: `wlast` (the four windows' states when the last drive ended, window i in bits 4i..4i+3, 15 for a state outside 0..14) and `wpress` (Interact presses the drives made on waiting windows).
- Probes: `touch-s2s-gw-c` now reports `out_g scenes wmask wlast wpress named smode remain`; `touch-s2s-gw-sc` keeps attempt 1's metrics. `touch-s2s-m3-gw-sc` is dropped.
- What the result means:
  - md1_2 reached: extend `touch-playthrough` with stretch 2 (with the naming plan that worked, filed first as the touch layer's naming action if the naming screen was seen);
  - `named` > 0: the naming screen is reached; `nleft` says whether Start, Circle confirmed it;
  - still held: `wlast` names the holding state per window, and `wpress` whether pressing happened at all.

### Attempt 2 results (`e6ecba7`; tier2-eval 45823175785, two shards): 125 pass, 1 fail, 0 error. **md1_2 reached.**

| probe | status | out_g | scenes | wmask | named | nleft | smode | evt | wlast | wpress | remain |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `touch-s2s-gw-sc` (Start, then Circle) | **pass** (map_cur = md1_2) | 1 (reached) | 4 | 15 (windows 0-3) | 929 | 179 | 0 | 0 | – | – | 3 |
| `touch-s2s-gw-c` (Circle only) | fail | 3 (timeout) | 3 | 6 | 929 | 0 | – | – | 0 | 6 | 2 |

Stretch 1 (`touch-playthrough`) is unchanged.

- **The fix worked.** With Interact pressed in every waiting state, the gate scene plays through, and both probes reach the naming screen at the same route frame (929): gameState 5 with `fieldEventCmd` 6, as the decomp suggests. (`smode` stays 0 because the naming check runs first.)
- **Start, then Circle confirms the default name.** That plan left the naming screen after 179 frames, back in field mode. The scene went on in all four windows, and then the route reached gateway 1 and md1_2. With Circle alone, the naming screen never closed (`nleft` 0) until the timeout.
- `remain` is read after the route ends. Once md1_2 has loaded, it describes md1_2's mesh, so 3 means nothing there.
- `fieldEventCmd` = 6 on the naming screen now has Tier 2 evidence from two probes. Promoting it to `confirmed` is left to the naming-action issue, together with its own acceptance scenario.

**Next (owner's stop condition):** the touch layer has no naming action, so it is filed as its own issue: in naming mode, offer "confirm the default name", which plays Start, then Circle. Once that is merged, `touch-playthrough` gets stretch 2: the scene-driving route, using that action's sequence.


## Stretch 2 in the chain (2026-11-27, after #289 merged)
- **Decision (agent default, Trip mode rule 11):** stretch 2 is its own chained scenario, `touch-s2-md1-2`, not a second segment inside `touch-playthrough`. Reason: `touch-playthrough` keeps snapshot `touch-md1-1`, which #289's `touch-s2n-naming-confirm` boots from; ending `touch-playthrough` in md1_2 would break that. The issue asks for "a Tier 2 chain", and snapshots are how chains work (#74). The name sorts after `touch-playthrough` (`touch-playthrough-2` sorted before it, and `chain.test.js` caught that).
- Segment `touch-2-gate-scene` (generated): wait 30, one `route` step to gateway 1 with `scene` driving and `naming` = `NAMING_ACTIONS.useDefault` (Start, then Circle), then waits for md1_2 and its load. Limits as `touch-s2n-naming-confirm` (timeout 9000, patience 120, detour 6, nudge 300, scene 3000).
- End checks: md1_2, field mode, fieldEventCmd ≠ 6, HP > 0, `sameState: rerun`. Keeps `touch-md1-2` for stretch 3.
- The budget-4 probes `touch-s2s-gw-c` and `touch-s2s-gw-sc` are dropped (branch-only; never on main).
- **Tier 2 run 1** (`cf0f9c7`, tier2-eval 45942082354): shards 0 and 1 green (shard 0: 63 pass, 0 fail). `touch-s2-md1-2` passes: `out_g` 1 (reached), `named` 929, `nleft` 179, `md1_2` 1, `field` 1, `evt_off` 1, `match` 1 (rerun from `touch-md1-1` ends in the same state). Same `named`/`nleft` as budget 4 attempt 2 and `touch-s2n-naming-confirm`. Run 2 (this notes push) checks it repeats.

## Stretch 3: md1_2 onwards (fresh 3-attempt budget, 2026-11-27)
Boots from `touch-md1-2` (kept by `touch-s2-md1-2`). md1_2's layout is unknown. Agent research (#120, 2026-11-26) says that inside md1_2, Biggs and then Jessie open doors. That is a source claim, not a result.

### Attempt 1 (route probes)
- **Slot limit.** The validator takes at most 128 Tier 2 scenarios (`MAX_SCENARIOS`, `harness/private-eval/validate/validate.js`, protected), and main had 126. So there are two probes, not the planned four. A probe that reads gateways 0–5's `fieldMapId` was dropped. The field ID at the end of each route says where that gateway leads instead.
- `touch-s3r-gw0` and `touch-s3r-gw1`: wait 30 frames, then a scene-driving `route` to gateway g with stretch 2's limits (timeout 9000, patience 120, detour 6, nudge 300, scene 3000), then wait 600 frames.
- Metrics: `out_g path locked scenes smode remain map_cur field`.
- What each result means:
  - `out_g` 1 with `map_cur` ≠ 118: the gateway leads to that field. If it isn't md1_1 (117), it is the way forward.
  - `out_g` 6: the gateway is unused (fieldMapId 0x7fff), or it has no walkable triangle.
  - `smode` 2: a battle started during a drive. The route doesn't fight, so attempt 2 needs the battle panel's turns (as stretch 1).
  - `out_g` 2 or 3, with `scenes` > 0: a scene or a closed door holds Cloud. The next step is a talk (`to: { model }`) to Biggs or Jessie.

### Attempt 1 results (`33fe2c9`; tier2-eval 46001970003, two shards): 127 pass, 1 fail (a probe), 0 error
| probe | status | out_g | path | locked | scenes | smode | remain | map_cur | field |
|---|---|---|---|---|---|---|---|---|---|
| `touch-s3r-gw0` | pass | 1 (reached) | 1 | 0 | 0 | 0 | 1 | 117 | 1 |
| `touch-s3r-gw1` | fail | 3 (timeout) | 36 | 0 | 3 | **2 (battle)** | 21 | 118 | 0 |

The other 126 scenarios are unchanged, including `touch-s2-md1-2`: named 929, nleft 179, match 1.
- **Gateway 0 leads back to md1_1** (117). It is in Cloud's arrival triangle, so the path is 1 triangle.
- **Gateway 1 is the way on.** Its path is 36 triangles with none locked. A **random battle** started during a scene drive (`smode` 2). The drive presses nothing in battle mode, so the route never got out of it. It timed out 21 triangles short, still in battle (`field` 0).
- Where gateway 1 leads is not measured yet. An unrelated scenario, `save-boot-3-player-model-nmkin-1`, shows nmkin_1 is field 120. That's a hint, not a result.

### Attempt 2: the route fights battles with the battle panel's actions
- **Route step `battle`** (runner/route.js, schema, format2.js) holds press groups for battle mode (gameState 2, the new `ROUTE_WATCH.battleMode`) inside a scene drive.
  - Each group is held 4 frames, one group every 30 frames, in turn.
  - New report: `battles`, the number of battles entered during drives.
  - A toy-backend unit test checks that a battle met on the way ends with the groups, and that the route then reaches the gateway. A second check: without groups, the route times out in the battle, as attempt 1 did.
- **Groups:** the battle panel's select, then Confirm (`BATTLE_PANEL_ACTIONS`, both Circle). That gives Attack (Command 1, the empty row-0 plan) on the first target, then Circle through the result screens. It is the fallback stretch 1's battle already won with.
- **Scenario `touch-s3-md1-2-gw1`** replaces both probes (127 Tier 2 scenarios in all). It boots from `touch-md1-2`, then routes to gateway 1 with timeout 24000 and scene drives of up to 6000 frames, then waits 600 frames.
  - End checks: field mode, map_cur ≠ md1_2 (`left`), HP in 1..9999 (`hp_ok`) and rerun `match`.
  - Metrics: `out_g battles remain map_cur field left hp_ok match`.
- It keeps no snapshot yet. Once `map_cur` shows where gateway 1 leads, the next push pins the end check to that field and keeps a snapshot for stretch 4.

### Attempt 2 results (`5b459a1`; tier2-eval 46004064090): 126 pass, 1 fail (`touch-s3-md1-2-gw1`)
| out_g | battles | remain | map_cur | field | left | hp_ok | match |
|---|---|---|---|---|---|---|---|
| **5 (no walkmesh)** | 1 | 21 | 118 | 1 | 0 | 1 | 1 |

- **The battle was won with the panel's select / Confirm loop.** Back in field mode, Cloud's HP is above 0, and the rerun matched, so it is deterministic. All other scenarios are unchanged.
- **Then the re-plan read no valid walkmesh** (outcome 5) at the same point, 21 triangles short. The drive ended after 90 field-mode frames with all windows closed. After a battle, though, md1_2 reloads: `reactor-mode-5` measured 588 still frames after the first battle. So the walkmesh or Cloud's triangle index was read mid-reload. This is a reading, not a measurement.

### Attempt 3 (last of this budget): a drive is quiet only in a settled field
- A scene drive counts a frame as quiet only when `fieldLoading` (`ROUTE_WATCH.fieldLoading` 0x800965E8, confirmed #77) reads 2, a settled field. It still needs 90 quiet frames before it ends and the route re-reads the walkmesh.
- New unit test: a toy battle followed by a 400-frame reload, where the player can't move. The route waits it out in one drive and reaches the gateway. A mutation that drops the settle check fails this test.
- The scenario is unchanged (`touch-s3-md1-2-gw1`). If `left` is 1, the next push pins the end field and keeps a snapshot. If not, the budget is spent and the blocker goes on #120.

### Attempt 3 results (`a343de4`; tier2-eval 46005660156): 126 pass, 1 fail. Budget spent (3 of 3).
| out_g | battles | remain | map_cur | field | left | hp_ok | match |
|---|---|---|---|---|---|---|---|
| 5 (no walkmesh) | 1 | 21 | 118 | 1 | 0 | 1 | 1 |

- These are exactly attempt 2's numbers. So the settle check isn't the cause, or `fieldLoading` was already 2 when the drive ended.
- What is known:
  - The battle is won with the touch layer's actions, deterministically.
  - md1_2 is still loaded (map_cur 118, field mode).
  - The route's re-plan after the drive fails one of three checks in `runRoute`: `readWalkmesh(...).error`, `readPlayer(...)` null, or `posI >= mesh.count`. A single metric can't say which.
- **Suggested next step (needs a new budget, so an owner decision):**
  - A diagnostic report: which of the three checks failed, and the walkmesh's error code.
  - Possibly the walkmesh or trigger pointer before and after the battle, compared as equal or unequal only.
  - If the battle moves the field's data and the pointer stays stale, the fix would be to re-read the pointer after the battle. If Cloud's triangle index is invalid after a battle, wait until it is valid.

## Stretch 3, budget 2 (owner, 2026-11-29)

### Attempt 1 results (`bc7ca30`, main with #304 merged in; tier2 check 141349956581): 128 pass, 1 fail (`touch-s3-md1-2-gw1`)
| out_g | remain | mfail | mwait | mpos | map_cur | left | match |
|---|---|---|---|---|---|---|---|
| 5 (no walkmesh) | 21 | 4 (pointers) | 600 | 32 | 118 | 0 | 1 |

- The walkmesh header (D_8009A044) reads, and its count is in range. But `g_WalkmeshTriangles` / `g_WalkmeshAccesses` don't agree with it, and they still disagree after 600 frames with nothing held. So this isn't a reload in progress: after the battle, one of the two sources stays different.
- The player reads (mpos 32: triangle 31). Deterministic (match 1).
- Which source is the stale one isn't known yet.

### Attempt 2: a single-source mesh after the wait
- `readWalkmeshFrom(readMem, source)` (`semantic/walkmesh.js`, synced) reads one source alone:
  - `'vars'`: the two overlay variables, which the movement code uses. The count is their span / 24, and the FieldWalkmesh count just before the triangles must equal it.
  - `'header'`: the header's mesh alone.
  - `readWalkmesh` is unchanged and stays the strict default.
- New route option `meshFallback` (schema, `format2.js`, needs `scene`). After a drive, if the pointers still disagree once `REPLAN_WAIT` runs out, the route takes the first consistent single source whose mesh holds the player's triangle. `mfail` becomes 7 (variables) or 8 (header); it stays 4 if neither is consistent.
- `touch-s3-md1-2-gw1` turns it on. Its metrics are unchanged; `mfail` now also says which source was used.
- Toy tests: a permanently stale triangles variable, with the player free to move. Without the option the route ends with no walkmesh. With it, the route waits the full 600 frames, then uses the header's mesh (8) and reaches the gateway. A mutation that drops the fallback fails the test. Unit tests for both sources: a stale variable, a stale header, and a count mismatch.
- **Hypothesis to test in Tier 2:** a source that passes its own consistency check describes the mesh the game moves Cloud on. If the route then stalls or misses the gateway, the chosen source is wrong for this field. Attempt 3 would then force the other source.

### Attempt 2 results (`3f951b5`; tier2 check 141354162732): 129 pass, 0 fail
| out_g | remain | mfail | mwait | mpos | map_cur | left | match |
|---|---|---|---|---|---|---|---|
| **1 (reached)** | 1 | **8 (header's mesh)** | 600 | 32 | **119** | **1** | 1 |

- **Cloud leaves md1_2 through gateway 1 to field 119**, with touch-layer actions only, and the rerun matches.
- After md1_2's battle, the header's walkmesh is the one the game moves Cloud on. The overlay variables stay different, or fail their own check: the fallback tries them first and didn't take them. Which of those two it is isn't reported.
- Next push: the end is pinned (`map_cur` equals 119, metric `at_end`, replacing `left`), and the scenario keeps snapshot `touch-s3-end` for the next stretch. Two green Tier 2 runs with identical metrics are needed before merging, as for stretch 2.

### Pinned results (`490cee6`; tier2 check 141358244470): 129 pass, 0 fail
| out_g | remain | mfail | mwait | mpos | map_cur | at_end | match |
|---|---|---|---|---|---|---|---|
| 1 | 1 | 8 | 600 | 32 | 119 | 1 | 1 |

- Identical to `3f951b5` (only `left` became `at_end`), so the route is deterministic over two Tier 2 runs. Snapshot `touch-s3-end` is kept at field 119.
- **Stretch 3 is done.** The next stretch boots from `touch-s3-end`.

## Stretch 4: field 119 onwards (fresh 3-attempt budget, 2026-11-29)
Boots from `touch-s3-end` (field 119, kept by `touch-s3-md1-2-gw1`). In the PS1 field list, 119 would be `nrthmk` (the reactor gate), then `nmkin_1` (120) and `elevtr1` (121). That is a source claim, not a result.

### Attempt 1 (gateway probes)
- `touch-s4r-gw0` … `touch-s4r-gw5`: wait 30 frames, then a scene-driving `route` to gateway g with stretch 3's limits (timeout 24000, patience 120, detour 6, nudge 300, scene 6000), battle groups (the battle panel's select, then Confirm) and `meshFallback`, then wait 600 frames. The cap is 192 Tier 2 scenarios, so main's 129 plus 6 fit.
- Metrics: `out_g path locked scenes smode battles remain map_cur`. Each probe passes when it ends in field mode in another field. They may fail by design.
- What each result means:
  - `out_g` 1 with `map_cur` ≠ 119: the gateway leads to that field. 118 is back to md1_2; anything else is a candidate for the way on.
  - `out_g` 6: the gateway is unused, or it has no walkable triangle.
  - `out_g` 2 or 3 with `scenes` > 0: a scene or a door holds Cloud. The next step is a talk (`to: { model }`).
  - `out_g` 5 at the start (`path` 0): the walkmesh's sources disagree at boot too. The start read then needs the same fallback.

### Attempt 1 results (`75354a2`; tier2 check 141489911250, tier2-eval 46308673959): 131 pass, 4 fail (probes, by design)
| probe | status | out_g | path | locked | scenes | smode | battles | remain | map_cur |
|---|---|---|---|---|---|---|---|---|---|
| `touch-s4r-gw0` | pass | 1 (reached) | 1 | 1 | 0 | 0 | 0 | 1 | 118 |
| `touch-s4r-gw1` | fail | 2 (stuck) | 0 | 1 | 0 | 0 | 0 | 2 | 119 |
| `touch-s4r-gw2` | pass | 1 (reached) | 4 | 1 | 0 | 0 | 0 | 1 | **120** |
| `touch-s4r-gw3` | fail | 6 (no goal) | 0 | 1 | 0 | 0 | 0 | 0 | 119 |
| `touch-s4r-gw4` | fail | 6 | 0 | 1 | 0 | 0 | 0 | 0 | 119 |
| `touch-s4r-gw5` | fail | 6 | 0 | 1 | 0 | 0 | 0 | 0 | 119 |

The other 129 scenarios are unchanged, including `touch-s3-md1-2-gw1` (out_g 1, mfail 8, map_cur 119, match 1).
- **Gateway 0 leads back to md1_2** (118). It is in Cloud's arrival triangle.
- **Gateway 2 leads to field 120**, 4 triangles away, with no scene and no battle on the way. This is the way on (in the PS1 field list, 120 would be `nmkin_1`, which is a source claim).
- Gateway 1 has no path that respects locked accesses (path 0; one triangle in the field is blocked). The free path stalls 2 triangles short. Where it leads isn't known. It isn't needed for the chain.
- Gateways 3–5 are unused (out_g 6).
- At boot the walkmesh reads cleanly in field 119: the stale-pointer problem seen after md1_2's battle doesn't carry over a field change.

### Stretch 4 scenario (`touch-s4-f119-gw2`)
- It replaces the probes. It boots from `touch-s3-end`, waits 30 frames, routes to gateway 2 with the same limits, battle groups and `meshFallback`, then waits 600 frames.
- End checks: field mode, `map_cur` = 120 (`at_end`), HP in 1..9999, and a rerun `match`. It keeps snapshot `touch-s4-end` for stretch 5.
- Metrics: `out_g remain battles mfail map_cur at_end match`.
- Merge needs two green Tier 2 runs with identical metrics (as stretches 2 and 3) and a reviewer PASS.

### Stretch 4 run 1 (`46a6a2c`; tier2-eval 46309803596): 130 pass, 0 fail
| out_g | remain | battles | mfail | map_cur | at_end | match |
|---|---|---|---|---|---|---|
| 1 (reached) | 1 | 0 | 0 | 120 | 1 | 1 |

- **Cloud leaves field 119 through gateway 2 to field 120**, with touch-layer actions only, and the rerun matches. There was no battle, and the walkmesh read cleanly (no fallback needed).
- All other scenarios are unchanged (`touch-s3-md1-2-gw1`: out_g 1, mfail 8, map_cur 119, match 1).
- This notes push is run 2, which checks the metrics repeat.

### Stretch 4 run 2 (`5ad2556`; tier2 check 141505512034, tier2-eval 46313621971): 130 pass, 0 fail
| out_g | remain | battles | mfail | map_cur | at_end | match |
|---|---|---|---|---|---|---|
| 1 | 1 | 0 | 0 | 120 | 1 | 1 |

- Identical to run 1, so the route is deterministic over two Tier 2 runs. Snapshot `touch-s4-end` is kept at field 120.
- **Stretch 4 is done.** Stretch 5 boots from `touch-s4-end` and starts with gateway probes in field 120, as stretches 3 and 4 did.

## Stretch 5: field 120 onwards (fresh 3-attempt budget, 2026-11-30)
Boots from `touch-s4-end` (field 120, kept by `touch-s4-f119-gw2`). In the PS1 field list, 120 would be `nmkin_1`. That is a source claim, not a result. #168 saw routes in this field, from a generated save, run out of time without stalling.

### Attempt 1 (gateway probes)
`touch-s5r-gw0` … `touch-s5r-gw5` are built as stretch 4's probes: wait 30 frames, then a scene-driving `route` to gateway g with stretch 3's limits, battle groups and `meshFallback`, then wait 600 frames. Metrics: `out_g path locked scenes smode battles remain map_cur`.

### Attempt 1 results (`6cfcea5`; tier2 check 141638913427, tier2-eval 46355581943): 131 pass, 5 fail (probes, by design)
| probe | status | out_g | path | locked | scenes | smode | battles | remain | map_cur |
|---|---|---|---|---|---|---|---|---|---|
| `touch-s5r-gw0` | pass | 1 (reached) | 2 | 8 | 0 | 0 | 0 | 1 | 119 |
| `touch-s5r-gw1` | fail | 2 (stuck) | 0 | 8 | 3 | 0 | 0 | 21 | 120 |
| `touch-s5r-gw2` | fail | 6 (no goal) | 0 | 8 | 0 | 0 | 0 | 0 | 120 |
| `touch-s5r-gw3` | fail | 6 | 0 | 8 | 0 | 0 | 0 | 0 | 120 |
| `touch-s5r-gw4` | fail | 6 | 0 | 8 | 0 | 0 | 0 | 0 | 120 |
| `touch-s5r-gw5` | fail | 6 | 0 | 8 | 0 | 0 | 0 | 0 | 120 |

The other 130 scenarios are unchanged, including `touch-s4-f119-gw2` (out_g 1, battles 0, mfail 0, map_cur 120, match 1).
- **Gateway 0 leads back to field 119.** It is 2 triangles away.
- **Gateway 1 is the only other gateway in use, so it is the way on.** Field 120 has 8 locked triangles, and no path to gateway 1 respects them (path 0). The route took the free path, ran 3 scene drives on the way (message windows; no battle), and then stalled 21 triangles short.
- Gateways 2–5 are unused (out_g 6).
- Hypothesis: something in the field has to happen before the locked triangles open, most likely a talk with one of the field's models. #168 found models 2–6 talkable here (TalkOff 0), and maybe 7 and 8.

### Attempt 2 (talk, then gateway 1)
`touch-s5t-m2` … `touch-s5t-m7`: wait 30 frames, then route to model m with a 600-frame talk phase, then route to gateway 1. Both routes use stretch 3's limits, battle groups and `meshFallback`; then wait 600 frames. Metrics: `out_t talk out_g path locked remain scenes map_cur`.
- What each result means:
  - `locked` < 8, or `path` > 0, after a talk: that talk opens the way. `map_cur` ≠ 120 with `out_g` 1 means it reached the next field.
  - `talk` 0: no window opened, so that model doesn't talk from where the route ended.
  - Every probe still `out_g` 2 with locked 8: the lock isn't a talk. Attempt 3 then looks at the 3 scenes on the free path, with per-leg reports (`legs`, `block`).

### Attempt 2 results (`20ae428`; tier2 check 141643052355, tier2-eval 46356879480): 130 pass, 6 fail (probes, by design)
| probe | out_t | talk | out_g | path | locked | remain | scenes | map_cur |
|---|---|---|---|---|---|---|---|---|
| `touch-s5t-m2` | 2 (stuck) | 0 | 3 (timeout) | 0 | 8 | 21 | 0 | 120 |
| `touch-s5t-m3` | 1 (reached) | 0 | 2 (stuck) | 0 | 8 | 21 | 0 | 120 |
| `touch-s5t-m4` | 2 | 0 | 3 | 0 | 8 | 21 | 0 | 120 |
| `touch-s5t-m5` | 2 | 0 | 3 | 0 | 8 | 21 | 0 | 120 |
| `touch-s5t-m6` | 3 (timeout) | 0 | 3 | 0 | 8 | 21 | 3 | 120 |
| `touch-s5t-m7` | 1 | **4** | 3 | 0 | 8 | 21 | 0 | 120 |

The other 130 scenarios are unchanged (`touch-s4-f119-gw2`: out_g 1, battles 0, mfail 0, map_cur 120, match 1).
- **The hypothesis is refuted for models 3 and 7:** after either talk, `locked` is still 8 and `path` 0. Model 7 opened a window 4 frames into its talk phase. Model 3 was reached but opened none.
- **Models 2, 4, 5 and 6 were never reached** (stuck or timeout), so a talk with one of them is still untested.
- Every route to gateway 1 ends **21 triangles short**, whatever the start. The route keeps moving without counting as stuck (out_g 3 in 5 of 6), as #168 saw. So Cloud is held at one place on the free path, most likely at a locked access the game enforces.
- Tier 2 cost: the 24000-frame timeouts took shard 0 to about 16 minutes.

### Attempt 3 (last of the budget): stall diagnostics
`touch-s5d-gw1`, `touch-s5d-m2`, `touch-s5d-m4`, `touch-s5d-m5`, `touch-s5d-m6`: one scene-driving route each, to gateway 1 or to a model attempt 2 didn't reach, with a 6000-frame timeout. Metrics: `out remain free detours block near wstall opened`. They measure where and why each route stops (a model in solid contact, a nearby model, an open window, nudge windows), so the next budget can act on facts rather than guesses.

### Attempt 3 results (`218736a`; tier2 check 141649908904, tier2-eval 46359058946): 130 pass, 5 fail (probes, by design)
| probe | out | remain | free | detours | block | near | wstall | opened |
|---|---|---|---|---|---|---|---|---|
| `touch-s5d-gw1` | 3 (timeout) | 21 | 38 | 6 | 0 | **4** (model 3) | 0 | 0 |
| `touch-s5d-m2` | 3 | 23 | 40 | 6 | 0 | **4** | 0 | 0 |
| `touch-s5d-m4` | 3 | 11 | 28 | 6 | 0 | **4** | 0 | 0 |
| `touch-s5d-m5` | 3 | 11 | 28 | 6 | 0 | **4** | 0 | 0 |
| `touch-s5d-m6` | 3 | 2 | 15 | 0 | 0 | 0 | 0 | 0 |

The other 130 scenarios are unchanged (`touch-s4-f119-gw2`: out_g 1, battles 0, mfail 0, map_cur 120, match 1). Each shard's eval step took about 9–10 minutes, down from 16 in attempt 2.
- **One barrier, at the same place on four routes.** The routes to gateway 1 and to models 2, 4 and 5 all stop exactly **17 triangles** along their free paths (38−21, 40−23, 28−11, 28−11). At the last stall, **model 3** is the nearest model in range on all four. It isn't in solid contact (block 0), no window is open (wstall 0), nudges opened none, and all 6 detours were used.
- **Model 6 is on this side of the barrier.** Its route ran out of time 2 triangles short, with no detour and no model near. Attempt 2's route to it ran 3 scene drives.
- So something next to model 3 holds Cloud: most likely a locked access that the field script opens. Attempt 2 reached model 3, but its 600-frame talk phase opened no window (talk 0).

### Stretch 5 stops (3/3 attempts, 2026-11-30)
The budget is spent without leaving field 120. What a next budget can try, using the facts above:
1. **Model 3's script:** whether it talks at all at this progress, from which side, and what opens the locked accesses near it. Xeeynamo/ff7-decomp may have field 120's script, as a reference for structure only.
2. **The stall point:** report the player's triangle and the blocked access at the 17-triangle mark (a new route report, or `legs` with `legFrom`), and try Interact there while facing each locked edge.
3. **Model 6 and the 3 scenes:** attempt 2's route to model 6 ran 3 scene drives that the gateway routes didn't. A talk with model 6 after reaching it (timeout above 6000 frames, 2 triangles left) is untested.
- Tooling: the probe generators (`stretch5Probe`, `stretch5ProbeScenario`) and their tests are at `218736a` on branch `issue-120-stretch-5`. PR #307 merged only these notes and `STATUS.md`.

## Stretch 5, fresh budget (owner, 2026-12-10)
Owner decision on #120: one fresh 3-attempt budget. Start from facts: model 3's script, the stall point, and a talk with model 6. Branch `issue-120-stretch-5b` (PR #346), from main. It boots from `touch-s4-end`.

Model 3's field script is game data. ff7-decomp (reference only) covers the executables, not field scripts, so this budget measures the model's behaviour rather than reading its script.

### Attempt 1 (`885e8d7`): act at the barrier
Ten probes, `touch-s5i-*`, generated by `stretch5Interact` / `stretch5InteractScenario`:
- **`touch-s5i-<dir>`, one per drag direction (8):**
  1. Route to gateway 1 with the first budget's diagnostic limit (6000 frames). That is `touch-s5d-gw1`'s route, which stalled 21 triangles short next to model 3.
  2. Drag `<dir>` for 8 frames, then tap Interact. Wait 60 frames.
  3. Route to gateway 1 again (3000 frames, scene driving).

  Metrics: `out_a remain_a scenes out_g path locked remain map_cur`.
- **`touch-s5i-m3`:** the same stall, then a talk route to model 3 (600-frame talk phase) from the barrier side, then gateway 1. Metrics: `out_a out_t talk out_g path locked remain map_cur`.
- **`touch-s5i-m6`:** a route to model 6 (12000 frames) with a 600-frame talk phase, then gateway 1. Metrics: `out_t talk talked out_g path locked remain map_cur`.

What each result means:
- `locked` < 8 or `path` > 0 on the last route: that action opened the lock.
- `out_g` 1 with `map_cur` ≠ 120: Cloud reached the next field.
- `scenes` > 0 on a direction probe: its Interact opened a window.

### Attempt 1 results (`de3c5b8`; tier2 check 149162990946): 143 pass, 10 fail (the probes, by design)
| probe | out_a | remain_a | out_t | talk | scenes | out_g | path | locked | remain | map_cur |
|---|---|---|---|---|---|---|---|---|---|---|
| `touch-s5i-<dir>`, all 8 directions | 3 | 21 | – | – | 0 | 3 | 0 | 8 | 21 | 120 |
| `touch-s5i-m3` | 3 | – | 1 (reached) | 0 | – | 3 | 0 | 8 | 21 | 120 |
| `touch-s5i-m6` | – | – | 3 (timeout at 12000) | 0 | – | 3 | 0 | 8 | 21 | 120 |

The other 143 scenarios are unchanged (`touch-s4-f119-gw2`: out_g 1, battles 0, mfail 0, map_cur 120, match 1).
- **The stall reproduces** at the same barrier: `remain_a` 21, as `touch-s5d-gw1`.
- **Interact at the barrier, facing each of the 8 directions, opens nothing.** No window opened (`scenes` 0), `locked` is still 8, and `path` is 0.
- **Model 3 from the barrier side:** reached, but its 600-frame talk phase opened no window (talk 0), exactly as from the start (first budget, attempt 2). So model 3 doesn't talk at this progress, from either side.
- **Model 6 isn't reached even in 12000 frames,** and was 2 triangles short at 6000 in the first budget. The route keeps moving without counting as stuck. It's the same pattern as the gateway routes, so the route there is circling or sliding, not progressing. The talk is still untested.
- What's ruled out so far: talks with models 3 and 7, Interact at the barrier in all 8 directions, nudges and detours.

### Next (attempt 2, planned)
A route that "moves but never stalls" is the common factor (gateway 1, models 2, 4, 5 and 6). The route can't yet say where it circles. Attempt 2 adds route reports, which needs `runner/route.js` and `harness/schema/`. Both are outside the contract's paths, so the PR must say so, and it is full class (already true).
- **`ptri`:** the player's triangle index + 1 at the end. A count, not geometry.
- **`ltouch`:** whether that triangle neighbours a locked triangle.
- **`loops`:** re-plans without progress (the same triangle recurring).
- Also report the free path's 3 scene drives (`wmask`, `wpress`, `ask`, `smode`) on the gateway route, to see whether one is a choice window whose answer matters.

### Owner hint (2026-12-10, chat; a source claim)
The owner's walkthrough of this field:
1. Walk forward to Barret near the entrance. He starts the opening talk.
2. Interact with Biggs on the right side of the first bulkhead door. That unlocks it.
3. In the middle chamber, interact with Jessie at the keypad on the left side of the second door.
4. The lower-right walkway is an optional dead end, with a chest.
5. Walk north through the second door into the elevator and press Confirm at the panel on its upper-left wall.

Reading against the probes, which is a hypothesis:
- Model 3 is the first door. It is next to the barrier and doesn't talk.
- Model 6 is Biggs, on this side of the barrier.
- Model 7, which talked, may be Barret.
- The routes to model 6 always **timed out** 2 triangles short. `runner/route.js` runs the talk phase only after `reached` or `stuck`, so **model 6 was never talked to**.

### Attempt 2: Biggs (model 6), touch-s5h-<dir>
For each of the 8 drag directions:
1. Route to model 6 (6000 frames; ends next to it).
2. Drag that way 8 times for 6 frames, each followed by 4 frames of drag + Interact.
3. Wait 60 frames.
4. Route to gateway 1 with scene driving.

Metrics: `out_t remain_t scenes wmask out_g path locked map_cur`. Attempt 1's `touch-s5i-*` probes are replaced; their generator and test stay.

What each result means:
- `scenes` > 0: the taps started a talk.
- `locked` < 8 or `path` > 0: the door opened.
- `map_cur` ≠ 120: Cloud left the field. The next field is the middle chamber or the elevator.

### Attempt 2 results (`0580d46`; tier2 check 149193491638): 143 pass, 8 fail (the probes, by design)
All 8 directions give identical metrics: out_t 3 (timeout), remain_t 2, scenes 3, wmask 3 (windows 0 and 1), out_g 3, path 0, locked 8, map_cur 120.
- The taps next to model 6 opened no window and changed nothing.
- The gateway route's 3 scene drives (two windows, so a two-speaker talk) came **after** the taps, on the way in. Every route to gateway 1 passes them; attempt 1's routes, which began with the stall route, saw none on their second route.
- Hypothesis: those scenes are Barret's opening talk (hint step 1), and Biggs only opens the door after it.

### Attempt 3 (last of this budget): the owner's order, touch-s5b-<dir>
For each of the 8 drag directions:
1. Route to gateway 1 (6000 frames): the scenes on the way, then the barrier stall.
2. Route to model 6.
3. Walk that direction with Interact taps.
4. Route to gateway 1 again.

Metrics: `scenes_a remain_t scenes wmask path locked remain map_cur`.

### Attempt 3 results (`c5c8bef`; tier2 check 149202776403): 143 pass, 8 fail (the probes; none left field 120)
| probe | scenes_a | remain_t | scenes | wmask | path | locked | remain | map_cur |
|---|---|---|---|---|---|---|---|---|
| left, up-left, down-left | 3 | 3 | **1** | **1** | 0 | 8 | **15** | 120 |
| up, up-right, right, down-right, down | 3 | 3 | 0 | 0 | 0 | 8 | 21 | 120 |

- **Progress: the first door opens.** With Barret's scenes first (scenes_a 3 on the first route), the route to model 6 ends 3 triangles short. Then the drag **left** (or up-left or down-left) with Interact taps starts a talk: a window 0 scene, driven at the start of the last route. After it, that route gets 6 triangles further, ending 15 short of gateway 1 instead of 21, past the first barrier. This fits the hint: Biggs, on the right of the door, talks when Cloud faces left toward him, and he opens the first door.
- `locked` 8 and `path` 0 are read when the last route starts, which is before the talk's window is driven. They don't show the change.
- **Hypothesis for the new stall at 15:** the second door, with Jessie at its keypad (hint step 3).
- The budget is spent (3 of 3) without leaving field 120.

### Next (needs a further budget)
1. Build on `touch-s5b-left`: after the last route's stall at 15, route to the model nearest Jessie's keypad, then repeat the drag-plus-Interact sweep.
2. Then go north to the elevator (gateway 1?) and press Confirm at the panel (hint step 5).
3. New reports to add:
   - `near` at the second stall, which names Jessie's model;
   - `locked` re-read after the scenes.

## Stretch 5, second fresh budget (owner, 2026-12-11)
Another fresh budget of 3 attempts, continuing PR #346 from `touch-s5b-left`'s state (Barret's scenes done, Biggs talked to, first door open).

### Attempt 1: the second door, touch-s5j-*
No snapshot was kept at that state (a probe keeps none), so every probe first replays `touch-5b-left`'s steps without its settle wait (`s5jPrefix`). The emulator is deterministic, so each ends at the same stall, 15 triangles short of gateway 1. Then:
- **`touch-s5j-<dir>`, one per drag direction (8):** drag that way 8 times with Interact taps (as attempt 3's), wait 60 frames, route to gateway 1 (3000 frames), then the same taps dragging up-left (the elevator panel on the upper-left wall, hint step 5, in case the route ends in the elevator). Metrics: `remain_a near_a scenes wmask path locked remain map_cur`. `near_a` (the nearest model at the prefix's last stall) should name Jessie's model.
- **`touch-s5j-m<k>`, k = 2, 4, 5, 7, 8:** a talk route to model k (6000 frames, 600-frame talk phase), then gateway 1. Metrics: `out_t remain_t talk scenes path locked remain map_cur`. Models 2, 4 and 5 were behind the first door before.

What a result means:
- `path` > 0 or `locked` < 8 on the last route: a lock opened (read after the prefix's scenes, unlike attempt 3's).
- `remain` < 15: Cloud got past the second stall.
- `map_cur` ≠ 120: Cloud left the field (the elevator or the next field).

Attempt 3's `touch-s5b-*` probes are replaced; their generator and test stay.

### Attempt 1 results (`76b3307`; tier2 check 149986122337): 145 pass, 6 fail, 7 error
The 7 errors (`touch-s5j-m5`, `-m7`, `-m8`, `-right`, `-up`, `-up-left`, `-up-right`) are the shard deadline (`--deadline-s` 1140): all `touch-*` scenarios chain to `touch-s4-end`, so they share one shard, and each probe replayed the ~15000-frame prefix. Every other scenario is unchanged.

| probe | remain_a | near_a | out_t | remain_t | talk | scenes | wmask | path | locked | remain | map_cur |
|---|---|---|---|---|---|---|---|---|---|---|---|
| down, down-left | 15 | 0 | – | – | – | 0 | 0 | 0 | **4** | 15 | 120 |
| left, down-right | 15 | 0 | – | – | – | 0 | 0 | 0 | **4** | **13** | 120 |
| m2 | – | – | 3 | 17 | 0 | 0 | – | 0 | 4 | 15 | 120 |
| m4 | – | – | 3 | **5** | 0 | 0 | – | 0 | 4 | 15 | 120 |

- **Biggs's talk opened 4 of the 8 locked triangles** (`locked` 4, read after the prefix's scenes). `path` is still 0: a second lock stands between Cloud and gateway 1, which fits the second door.
- **No model is within 256 at the second stall** (`near_a` 0), so whoever opens the second door is not standing at the stall.
- Sweeps left and down-right get 2 triangles further (13), then stop. No sweep opened a window.
- Model 2's route ends 17 triangles short (behind the second lock, or elsewhere); model 4's ends **5** short, with no talk (timeout, so the talk phase never ran).
- Models 5, 7 and 8 are untested (deadline).

### Attempt 2: a snapshot after Biggs, then cheap probes
- **`touch-s5-biggs`** (passes): `touch-5b-left`'s steps with all reports moved to the end route, end checks field 120, field mode, HP > 0 and a rerun match; it keeps snapshot `touch-s5-door1`. It becomes the next link of the chain once a probe works.
- **`touch-s5k-m5`, `-m7`, `-m8`:** from that snapshot, a talk route to the model (6000 frames, 600-frame talk phase), then gateway 1.
- **`touch-s5k-m4-<dir>`, dir = left, up-left, up:** route to model 4 (ends 5 short), then the Biggs pattern: drag that way 8 times with Interact taps, then gateway 1. Jessie's keypad is left of the second door.

### Attempt 2 results (`dc05daf`; tier2 check 149999445600): 146 pass, 6 fail (the probes), 0 error
**`touch-s5-biggs` passes**: remain 15, map_cur 120, at_end 1, match 1. Snapshot `touch-s5-door1` (past the first door) is a working chain link.

| probe | out_t | remain_t | talk | scenes | wmask | path | locked | remain | map_cur |
|---|---|---|---|---|---|---|---|---|---|
| m4-left, m4-up-left, m4-up | 3 | 5 | – | 0 | 0 | 0 | 4 | 13 | 120 |
| m5 | 3 | 5 | 0 | 0 | – | 0 | 4 | 15 | 120 |
| m7 | 2 (stuck) | 1 | **3** | 0 | – | 0 | 4 | 13 | 120 |
| m8 | 3 | 24 | 0 | 0 | – | 0 | 4 | 15 | 120 |

- Model 7 talks again (a window 3 frames into its talk phase), but the lock is unchanged (`locked` 4, `path` 0).
- **Models 4 and 5 both end 5 triangles short**, by timeout: the "moves but never stalls" pattern the first door showed before Biggs. The Biggs pattern at model 4 (left, up-left, up) opens nothing.
- Model 8 is far (24 short).

### Attempt 3 (last of this budget): the Biggs pattern at model 5, touch-s5k-m5-<dir>
From `touch-s5-door1`: the route to model 5, then the drag with Interact taps in every direction, then gateway 1; plus model 4 in the two right-side directions not yet tried (`touch-s5k-m4-right`, `-down-right`). Ten probes, to stay inside the chain shard's deadline.

### Attempt 3 results (`0eedf82`; tier2 check 150007633922): 146 pass, 10 fail (the probes), 0 error
`touch-s5-biggs` passes again with the same metrics (remain 15, map_cur 120, at_end 1, match 1).

| probe | out_t | remain_t | scenes | wmask | path | locked | remain | map_cur |
|---|---|---|---|---|---|---|---|---|
| m5: left, up, up-left, up-right, down-right; m4: down-right | 3 | 5 | 0 | 0 | 0 | 4 | 13 | 120 |
| m5: right, down, down-left; m4: right | 3 | 5 | 0 | 0 | 0 | 4 | 15 | 120 |

- **The Biggs pattern at model 5, in all 8 directions, and at model 4, now in 5 directions, opens nothing.** No window, `locked` 4, `path` 0.
- The routes to models 4 and 5 always time out 5 triangles short. As with Biggs before, the talk can't be reached by the route alone.

### Stop: second fresh budget spent (3 of 3)
Facts after six attempts over two budgets:
- Barret's scenes, then Biggs (model 6; a left drag with Interact taps), open 4 of field 120's 8 locked triangles. Cloud gets past the first door. This state is kept by the passing link `touch-s5-biggs` (snapshot `touch-s5-door1`).
- The other 4 locked triangles still cut every path to gateway 1.
- Model 7 talks but changes nothing. Models 4 and 5 can't be reached within 5 triangles, and neither talks to the taps. Model 8 is 24 triangles away, and model 2 is 17.
- No model stands within 256 of the second stall.
- Untested: the remaining 3 directions at model 4 (down, down-left, up-right); whether gateway 1 is reachable on foot at all, or the elevator (hint step 5) leaves the field by a scene rather than a gateway; where in field units the second stall and models 4 and 5 lie relative to each other.

**This PR is now mergeable as one link:** the probe scenarios are removed (their generators and Tier 1 tests stay, as with earlier attempts), and only `touch-s5-biggs` is added to Tier 2.

Tier 2 on `c3a6ba6` (main merged, probes removed; check 150016693363): **146 pass, 0 fail**; `touch-s5-biggs` remain 15, map_cur 120, at_end 1, match 1, the same as on `dc05daf` and `0eedf82`.
