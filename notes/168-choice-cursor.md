# #168: the dialogue choice cursor (dialogPointer, dialogPointerY)

Status (2026-11-28): **fourth budget spent (3/3), no ask reached; `status:blocked`**. The `ask` route tooling is kept (PR #298); the probes are removed. See "Fourth budget" and "Blockers after the fourth budget" at the end. (2026-11-13 status of the first budget follows.) All three attempts are used and none reached a choice window, or any window at all, in mktinn. The scenarios and the mktinn save are removed; their definitions are in this branch's history (`f8c5b7c`, `f2f9903`, `f780865`).

## The problem
#108 confirmed window 0's state but reached no choice window (field opcode `ask`). To confirm `dialogPointer` (pointerEnabled, +0x1A) and `dialogPointerY` (pointerY, +0x26) a scenario has to reach one. No route is known.

## Constraint: one free scenario slot
Tier 2 runs at most 64 scenarios (the validator's cap, `harness/private-eval/validate/validate.js`, protected). Main holds 61 tier 2 scenarios (the run on `f8c5b7c` counted 62 with this PR's one; the other files in `harness/scenarios/` are tier 1), so an attempt can add **three** scenarios without removing an acceptance check. Removing other issues' acceptance checks would weaken tests, so attempts here stay within those three slots, at most 8 metrics each.

## Choosing a candidate (references only; no game text read)
- ff7-flat-wiki @ `6389365` `docs/FF7/Field/Script/Opcodes/48_ASK.md`: ASK opens a window with options picked with the pointer.
- ff7-flat-wiki `docs/FF7/Savemap.md` names script places where choices are recorded, e.g. `{mktinn/cloud/s4}` (the Wall Market inn's vending machine: 200/100/50 gil items), Tifa's drink choice in mds7 (needs that scene's progress value), Aerith's flower (needs its progress value). No source documents the main progress value of those scenes, so story-triggered choices would be a blind search over progress values, which one slot per run can't afford.
- An innkeeper's "stay the night?" is a plain talk to an NPC that inns offer at any progress (hypothesis). Wall Market's inn (`mktinn`, field 0xC7 per `docs/FF7/Field/Field_ID.md`) is chosen over Kalm's (`elminn_1`): Kalm's inn hosts the flashback scene (`{elminn_2/ballet/s11}`), so its scripts are more likely to branch on progress.
- Talking (Xeeynamo/ff7-decomp@2c9239a `src/field/field_entity.c` FieldEntityCheckTalk, via #112): a Circle press talks to a model within TalkRange + SolidRange that the player faces within 64/256 of a turn. Walking toward an NPC faces it.

## Attempt 1 plan (diagnostic; one push)
`save-boot-14-choice-mktinn-diag`: boot `harness/saves/disc1-mktinn.json` (mktinn, triangle 0, x 0x7FFF, progress 6, Cloud alone, as #99's saves), load as `save-boot-1-load`, 60 frames with no input. Checks the field ID (199) and field mode. Reports `load_done`, `model_count`, and for models 1-3 the sign of PosX and PosY minus the player's (`d1x` … `d3y`). Only signs and counts leave.

What decides attempt 2: the load works, and a model's signs say which way the NPCs lie (models at the player's position, signs 0/0, are likely hidden party models). Attempt 2 then walks that way pressing Circle, and waits until window 0 is in state 6 with pointerEnabled 1; if that works it becomes the acceptance (Down → pointerY + 16, Up → back, Circle closes; rerun matches).

## Results

### Attempt 1 (`f8c5b7c`, tier2: 62 pass, 0 fail)
| scenario | load_done | model_count | d1x d1y | d2x d2y | d3x d3y |
|---|---|---|---|---|---|
| save-boot-14-choice-mktinn-diag | 295 | 5 | 1 −1 | 1 −1 | 1 −1 |

Reading: the generated save loads into mktinn (field ID 199 checked, field mode). The field has 5 models; models 1-3 all lie at larger PosX and smaller PosY than the player, so none is a hidden party model parked on the player (signs would be 0). Every earlier scenario passed unchanged. The diagnostic is removed; its definition is in `f8c5b7c`.

### Attempt 2 plan (one push, three scenarios)
How the pad maps to PosX/PosY depends on the field's camera (at md1stin Right raised PosX, Down lowered both, #77), so three directions are tried at once: `save-boot-14a` Right, `14b` Down, `14c` Right+Down. Each holds its direction for 120 frames from the load point (the walk ends against whatever is in the way, facing it), then presses Circle every 30 frames until window 0's pointerEnabled reads 1 (`ptr_wait`; timeout 1800 frames fails the scenario). Circle every 30 frames advances any plain message before a question, and is rare enough not to pick the option in the frame the pointer appears. Then Down (4 frames) and 12 still frames: `ptr_y` (pointerY), `down_dir` (its sign of change), `win6` (still state 6). `x_dir`/`y_dir` say which way the walk went, so a failed direction still tells the camera mapping.

What decides attempt 3 (the acceptance): a scenario where ptr_wait > 0, win6 = 1 and down_dir = 1 shows the pointer; attempt 3 adds Up (back to the first row: pointerY returns) and Circle (window closes), in that direction only, and confirms both entries.

### Attempt 2 (`f2f9903`, tier2: 61 pass, 3 fail)
| scenario | load_done | ptr_wait | x_dir y_dir | ptr_y | down_dir | win6 | match |
|---|---|---|---|---|---|---|---|
| save-boot-14a-choice-mktinn-right | 295 | **0 (timeout)** | 0 0 | 0 | 0 | 0 | 0 |
| save-boot-14b-choice-mktinn-down | 295 | **0 (timeout)** | 0 0 | 0 | 0 | 0 | 0 |
| save-boot-14c-choice-mktinn-right-down | 295 | **0 (timeout)** | 0 0 | 0 | 0 | 0 | 0 |

Every other scenario passed unchanged.

Reading:
- In none of the three directions did pointerEnabled read 1 within 1800 frames of Circle every 30 frames after the walk. **No choice window was reached.**
- A timeout stops the script and zeroes every check (README, Conditions), so `x_dir`/`y_dir` say nothing about where the walk went, and nothing tells whether *any* window opened (a plain message from an NPC, or none at all). That is the design flaw to fix: a raw memory metric (a location named in `metrics`) still reports its value after a timeout (as `map_cur` did in #108's timed-out diagnostic), while `change`/`compare` checks don't.

## Options for attempt 3 (the last in the budget)
1. **Same field, robust diagnostics plus a wider search.** Per scenario, walk several legs (e.g. Right, then Up, then Left) with Circle presses between legs, then the pointer wait. Report raw `win0` and `ptr_en` (they survive a timeout), and replace `change` checks by `mark`-free raw evidence where possible. This tells whether any NPC was talked to.
2. **Another candidate.** The inn's vending machine (`{mktinn/cloud/s4}` in ff7-flat-wiki Savemap: a 200/100/50 gil choice) is a script of Cloud's own entity, which suggests a trigger the player walks into rather than an NPC talk; where it is in the room is unknown.
3. **Stop:** record that no choice window is reachable with the current boot points, and ask (as a `needs-owner` question) for a documented progress value for a story choice (Aerith's flower in md8_1, Tifa's drink in the Seventh Heaven fields).

If attempt 3 also fails, the contract says stop and report the blockers on #168.

## Attempt 3 plan (chosen: option 1, reworked; one push, the same three slots)
Checked against the reference first (Xeeynamo/ff7-decomp@2c9239a, reference only, no code copied): `include/game.h` WindowData puts pointerEnabled at +0x1A and state at +0x2C, so the addresses are right. `src/field/field_dialog.c` FieldDialogAskUpdateStates is the only writer of pointerY (`selectedLine * 16 + 6`, only while an ask waits in TXT_DONE) and sets pointerEnabled 1 there; it also blinks pointerEnabled while an ask window closes. A plain message (FieldDialogMessageUpdateStates) never sets it, so attempt 2's timeouts mean no ask was shown, not a bad address.

What changes from attempt 2:
- **Talk while walking.** Attempt 2 walked for 120 frames and only then pressed Circle, so a walk that slid past an NPC, or stopped out of talk range, never talked. Now phase 1 holds the direction plus Circle for 7 of every 8 frames (a Circle edge every 8 frames while the player walks and faces the way it goes), until window 0 leaves state 0: `win_wait`, timeout 600. It ends on the first frame any message or ask opens, so the player stops there.
- **Every phase reports its own metric.** Earlier wait metrics survive a later timeout (attempt 2's `load_done` did), so the first zero says how far it got: `win_wait` 0 = no talk in that direction; `win_wait` > 0 and `ptr_wait` 0 = a plain message, no ask.
- **The acceptance is in the same run.** After `ptr_wait`: mark `ask`, Down (4 frames, one edge) + 12, mark `down`, Up (4) + 12, `still6` (window 0 still in state 6), Circle (4) picks and closes (`close_wait`: window 0 back to 0, timeout 300), `match` (rerun). pointerY is written only while an ask waits, so its end value is the one after Up: `up_dir` = −1 (lower than after Down: Up moved it, so Down had raised it; Up can only lower or keep it) and `back_dir` = 0 (where the pointer appeared). One edge moves one line, and pointerY is line × 16 + 6, so a one-line move is +16 (from the reference; the run reports signs only).
- Directions as attempt 2 (14a Right, 14b Down, 14c Right+Down), since attempt 2's walk results were lost to the timeouts.

Pass for #168: in one direction, all of win_wait, ptr_wait, still6, close_wait > 0, up_dir −1, back_dir 0, match 1. Then `dialogPointer`/`dialogPointerY` become confirmed, the passing scenario stays and the other two are removed. If none passes, the budget is spent: remove the three scenarios (keep a passing one only), record the metrics here and the blockers on #168, and leave it `status:blocked`.

### Attempt 3 (`f780865`, tier2: 61 pass, 3 fail)
| scenario | load_done | win_wait | ptr_wait | up_dir | back_dir | still6 | close_wait | match |
|---|---|---|---|---|---|---|---|---|
| save-boot-14a-choice-mktinn-right | 295 | **0 (timeout)** | 0 | 0 | 0 | 0 | 0 | 0 |
| save-boot-14b-choice-mktinn-down | 295 | **0 (timeout)** | 0 | 0 | 0 | 0 | 0 | 0 |
| save-boot-14c-choice-mktinn-right-down | 295 | **0 (timeout)** | 0 | 0 | 0 | 0 | 0 | 0 |

Every other scenario passed unchanged.

Reading: in none of the three directions did window 0 leave state 0 within 600 frames of walking with a Circle edge every 8 frames. So no talk happened at all: not a plain message, not an ask. Attempt 2's timeouts are explained by the same thing. Possible causes, none tested:
- the walk never comes within talk range of models 1-3 in these directions (camera mapping unknown here; the walk may stop against furniture or a counter);
- models 1-3 are not talkable at this progress value (their talk scripts may be disabled, or they may be props and not NPCs);
- the player cannot move from triangle 0's centroid in mktinn (never checked here; #99 checked movement in five other fields only).

## Blockers (for whoever takes #168 next)
1. **No known route to an ask.** One field with three directions and two talk methods found no window. A blind search costs one push per three tries, against a 64-scenario cap that main nearly fills (61).
2. **What would unblock it:** a documented location of a talkable NPC with an ask: a field, a progress value and a position. For example, a source giving the innkeeper's coordinates in an inn whose script asks at any progress, or a documented progress value for a story choice (Aerith's flower in md8_1, Tifa's drink in Seventh Heaven). Another way is a diagnostic budget of more than 3 slots, from freeing slots or raising the cap: the cap is in `harness/private-eval/` (protected), so that needs the owner.
3. A cheaper next diagnostic, if someone retries: report `x_dir`/`y_dir` from a walk with **no** wait (so a timeout can't zero them) and `fieldSolidRange`/talk-range signs to models 1-3 (as #112's `nearby()` does). That tells whether the walk reaches any model before any more talk attempts.

---

# Fresh budget (owner, 2026-11-18)
The owner gave a fresh budget of three attempts and asked for the cheaper diagnostic first: a walk with no wait (so a timeout can't zero `x_dir`/`y_dir`) and talk-range signs to the models, before any more talk attempts. The Tier 2 cap is now 128 (82 used on main at the start), so the diagnostic can be wider than one field's three slots.

## Attempt 1 (fresh budget): walk and talk-range diagnostic
**New check kind `near`** (`runner/format2.js` `nearOutcome`, schema, `harness/README.md`; outside the contract's listed paths, so this PR is full class): the sign of `floor(hypot(x − toX, y − toY)) − sum(range)` after `>> shift`. With TalkRange of model k and the player's SolidRange as the range, −1 is the distance half of the field talk rule (`semantic/nearby.js talkCheck`, #112). Only the sign leaves. Tier 1 tests: `runner/test/unit/format2.test.js` "near checks (#168)".

**Scenarios** (generated by `runner/test/unit/choice-scenarios.js`; `harness/saves/disc1-mktinn.json` restored from `f8c5b7c`). mktinn has 5 models, so models 1-4 (attempt 1 of the first budget checked only 1-3):
- `save-boot-16a-mktinn-talk-ranges`: at the load point (+60 frames): `self` (the player against itself: must be −1, checks the wiring), `n1`..`n4`, `win0`.
- `save-boot-16b-mktinn-talk-off`: TalkOff of models 1-4 (0 = talkable).
- `save-boot-16-walk-{s,l}-{dir}`: 8 pad directions × 40 or 160 held frames, then 20 still frames, no wait after the load: `x_dir`, `y_dir` (since the load), `n1`..`n4` at the end, `win0`.

Most of these fail by design (an `is: within` check that does not hold fails its scenario, and so does a walk that does not move); the metrics are the result. They are removed, or reduced to the acceptance, before merge.

What decides attempt 2:
- `self` −1, else the check is miswired: fix that first.
- a model with TalkOff 0 that some walk brings within range (n = −1): attempt 2 walks that way and presses Circle, then waits for the ask pointer (the acceptance chain from the first budget's attempt 3);
- every TalkOff set, or no walk coming near: mktinn is a dead end at this progress value, and attempt 2 moves to another field from #80/#99's catalogue with the same diagnostic.

### Attempt 1 (fresh budget) results (`87d7724`, tier2: 83 pass, 17 fail; every fail is a diagnostic)
| scenario | load_done | self | n1 | n2 | n3 | n4 | win0 | x_dir y_dir |
|---|---|---|---|---|---|---|---|---|
| save-boot-16a-mktinn-talk-ranges | 295 | **−1** | 1 | 1 | 1 | −1 | 0 | — |
| all 16 walks (8 directions × 40 and 160 frames) | 295 | — | 1 | 1 | 1 | −1 | 0 | **0 0** |

`save-boot-16b-mktinn-talk-off`: m1_off … m4_off = **1, 1, 1, 1**. Every other scenario passed unchanged.

Reading:
- `self` −1: the `near` check is wired correctly (distance 0 < SolidRange).
- **The player does not move in mktinn**: no direction, short or long, changes PosX or PosY. The first budget's attempt 3 note listed this as an untested cause; it is the cause.
- **Every mktinn model has TalkOff set**, so the game would talk to none of them even in range. Model 4 lies within range of the player from the load point and never moves away (the player doesn't move); a party model parked on the player is likely (hypothesis).
- So mktinn at the generated saves' progress value (6) is a dead end for any talk. Both earlier attempts with talk there could not have worked. The mktinn scenarios and save are removed (definitions in `87d7724`).

## Attempt 2 (fresh budget) plan: five fields, talkability and a talk sweep with the acceptance in-run
The five #99 boot points where the pad does move the player: md1_2 (118), nmkin_1 (120), md8_1 (133), mds7st1 (144), mds7 (151). Saves as `disc1-nmkin-1` (triangle 0, x 0x7FFF, progress 6, Cloud alone), field ID changed.
- `save-boot-16-<field>-talk-off`: `cnt` (g_FieldModelCount) and `off1`..`off6` (TalkOff of models 1-6). Says which fields have talkable models at all, whatever the sweep finds.
- `save-boot-16-<field>-talk-<dir>`, 8 directions: walk pressing Circle until window 0 opens (`win_wait`, timeout 600), then Circle every 8 frames until pointerEnabled reads 1 (`ptr_wait`, timeout 900; the wait ends on that frame, before the next edge), then the acceptance chain of the first budget's attempt 3 (Down, Up, `still6`, Circle closes `close_wait`, `up_dir` −1, `back_dir` 0, `match`).

45 scenarios, 127 of the 128 allowed. Pass for #168: one talk scenario passes in full. Then `dialogPointer`/`dialogPointerY` become confirmed, that scenario stays (renamed into the acceptance) and the rest go. If none passes: `win_wait` > 0 with `ptr_wait` 0 means a plain message (a talkable NPC, no ask in that direction); `off*` says where talks are possible at all. That decides attempt 3, the last.

### Attempt 2 (fresh budget) results (`f885ac7`, tier2: 87 pass, 40 fail; the eval step took 16.4 min of the sandbox's 20)
| field | load_done | cnt | off1..off6 | talkable (TalkOff 0, index < cnt) |
|---|---|---|---|---|
| md1_2 (118) | 354 | 4 | 0 0 0 0 0 0 | 1, 2, 3 |
| nmkin_1 (120) | 352 | 9 | 1 0 0 0 0 0 | 2-6 (and maybe 7, 8) |
| md8_1 (133) | 342 | 5 | 1 1 1 1 0 0 | none |
| mds7st1 (144) | 392 | 10 | 1 1 1 0 0 0 | 4-6 (maybe 7-9) |
| mds7 (151) | 474 | 11 | 0 1 1 1 1 1 | 1 (maybe 7-10) |

All 40 talk sweeps: `win_wait` 0, so window 0 never opened within 600 frames of walking with a Circle edge every 8 frames, in any direction, in any field. Every earlier scenario passed unchanged.

Reading:
- Talkable models exist in four fields (TalkOff 0), unlike mktinn and md8_1.
- Window 0 never opened. Two causes are left, not told apart by this run: (a) the straight walks never come within talk range of a talkable model while facing it; (b) a talk opens its message in window 1, 2 or 3 (g_WindowData holds four windows, #108's note; a field script names the window) and window 0 was the only one watched. A third, (c) a talkable model whose script has no talk handler at this progress value, would also give this.

## Attempt 3 (fresh budget, the last) plan: reach and window diagnostic
The four fields with talkable models, 8 directions each (32 scenarios, shorter than attempt 2's so the run stays well inside the sandbox time): hold the direction for 300 frames, press Circle once (4 frames), wait 30 frames. Nothing waits after the load, so nothing can zero the results. Reports `w0`..`w3` (raw state of each window) and `n<k>`, the `near` sign for up to three talkable models per field.

What it tells:
- some `n<k>` −1 with a window not 0: a talk works. If it is window 1-3, (b) is the cause and the window index is the fix.
- some `n<k>` −1 with every window 0: in range but no window, so either the facing was wrong or (c).
- no `n<k>` −1 anywhere: (a). Straight walks from triangle 0 don't reach the NPCs, and steering needs the camera mapping per field first.

Attempt 3 can't pass the acceptance by itself: it ends the fresh budget. #168 then goes back to `status:blocked` with these results and the next method.

### Attempt 3 (fresh budget) results (`d731bc3`, tier2: 82 pass, 32 fail; eval step 10.2 min)
| field | every direction: n (talkable models) | windows at the end |
|---|---|---|
| md1_2 | n1 n2 n3 = 1 1 1 | all 0 |
| nmkin_1 | n2 n3 n4 = 1 1 1 | all 0 |
| mds7 | n1 = 1 | all 0 |
| mds7st1 | n4 n5 n6 = 1 1 1 | all 0, **except `down`: w1 = 6** |

Every other scenario passed unchanged.

Reading:
- **No walk ended within talk range of any watched talkable model** (no −1 anywhere), so (a) holds for those models: straight 300-frame walks from triangle 0 don't reach them.
- **mds7st1, walking down, then Circle: window 1 is in state 6** (text shown, waiting for Circle) 30 frames after the press. Window 0 stayed 0. So **at least one message there opens in window 1, not window 0**. Every earlier attempt watched only window 0, so any talk that used window 1 would have looked like nothing.
- Models 4-6 were all out of range, so the message did not come from them. It came from a model not watched here (7-9; `cnt` is 10) or from a script line or trigger crossed while walking. Whether it is an ask, and which model or line it is, is not known (one run, not rerun).
- Window 1's state at +0x2C of g_WindowData[1] (0x800832D0) is a hypothesis: it has the same layout as window 0, per the reference (4 windows, 0x30 each).

## Blockers after the fresh budget (2026-11-19)
Both budgets are spent (3 + 3 attempts). The fresh budget's results narrowed the problem down:
1. mktinn and md8_1 at progress 6 have no talkable models, and the player can't move in mktinn.
2. md1_2, nmkin_1, mds7 and mds7st1 have talkable models, but straight walks from the generated saves' start point don't reach them.
3. **Lead:** in mds7st1, walking down for 300 frames and pressing Circle opens a message in **window 1**. The next attempt should start there:
   - watch window 1 (state, pointerEnabled at 0x800832BA, pointerY at 0x800832C6);
   - rerun the walk to confirm it is deterministic;
   - press Circle through the message and see whether a choice follows.

   If a choice appears in window 1, `dialogPointer` / `dialogPointerY` should become per-window entries; `dialogue()` reads window 0 only today.
4. The Tier 2 time budget is tight. 45 long scenarios took 16.4 of the sandbox's 20 minutes, so a search must be short scenarios with no long waits.

The new `near` check (format 2) and its tests stay; the diagnostics are removed (definitions in `87d7724`, `f885ac7`, `d731bc3`).

## Third budget (owner, 2026-11-23): from the mds7st1 window-1 lead
The owner's method: rerun the down walk, press Circle through the message while watching window 1's state, pointerEnabled and pointerY, and make the pointer entries per-window if a choice appears.

**The first two steps are already on main**, from #224 (`notes/224-window1-state.md`):
- `save-boot-19a` repeats the down walk with a rerun match: window 1 reaches state 6 28 frames after Circle, with `ptr1` (window 1's pointerEnabled) at 0.
- `save-boot-19b` presses Circle through the message: window 1 leaves 6 at once and reads 0 three frames later, and window 0 stays 0.
- #237 showed this is model 7's talk (the talk rule holds there).

So the window-1 lead is a **plain one-page message, not an ask**, and is deterministic. That route has no choice to find.

### Attempt 1 plan: steering diagnostic in mds7st1
The other talkable models in the field are 4-6 (#168) and 8-9 (#237), all TalkOff 0. No straight walk tried so far brings one into range. Steering to them needs:
- the field camera's pad-to-world mapping;
- each model's position relative to the player.

So attempt 1 runs 8 short scenarios. Generator: `runner/test/unit/choice-cursor-scenarios.js`; tests: `choice-cursor.test.js`.

| scenario | what | metrics |
|---|---|---|
| `save-boot-28a-steer-loaded` | load the save; check a settled field 144; keep snapshot `mds7st1-loaded` | `load_done`, `cnt` |
| `save-boot-28b-steer-{up,down,left,right}` | from the snapshot, hold the direction 60 frames | `dx`, `dy`: the sign of the player's PosX / PosY change |
| `save-boot-28c-steer-sides` | from the snapshot: which side of the player models 4, 5, 6 and 8 stand on | `sx<k>`, `sy<k>`: sign of model − player |
| `save-boot-28d-steer-dist` | ground distance to models 4, 5, 6 and 8 against 256 and 1024 field units | `d<k>_256`, `d<k>_1024` |
| `save-boot-28e-steer-rest` | the same for model 9, and for model 7 (the down walk reaches it, so it calibrates) | `sx9`, `sy9`, `d9_*`, `sx7`, `sy7`, `d7_*` |

What decides attempt 2: for each candidate, the pad direction or directions that move towards it, and roughly how far. Attempt 2 then walks to each candidate in turn and talks, watching every window's state and pointerEnabled. A distance check may fail by design. Only the snapshot keeper (28a) and the steering walks must pass.

### Attempt 1 results (`de91358`, tier2: 115 pass, 2 fail; both fails are distance checks that may fail by design)
`save-boot-28a`: load_done 392, cnt 10. Every earlier scenario passed unchanged.

Pad mapping (28b, 60 frames each, sign of the player's PosX / PosY change):

| pad | dx | dy |
|---|---|---|
| up | −1 | +1 |
| down | +1 | −1 |
| left | −1 | −1 |
| right | +1 | +1 |

So the camera turns the pad 45° against the world axes, and each diagonal moves along one axis: up+left −x, down+right +x, up+right +y, down+left −y (inferred from the four, not measured).

Models (28c, 28d, 28e; side = sign of model − player, d = sign of ground distance − n):

| model | sx | sy | pad towards it | d_256 | d_1024 |
|---|---|---|---|---|---|
| 4 | −1 | −1 | left | +1 | +1 |
| 5 | −1 | +1 | up | +1 | +1 |
| 6 | +1 | −1 | down | +1 | +1 |
| 8 | −1 | +1 | up | +1 | +1 |
| 9 | +1 | −1 | down | +1 | +1 |
| 7 (talker) | +1 | −1 | down | +1 | **−1** |

Reading:
- Model 7 lies on the down side, 256–1024 field units away. That matches #224: the down walk reaches it. So the mapping and the sides agree.
- Every candidate is more than 1024 field units away. 6 and 9 lie in the same quadrant as 7 and farther, so a down walk meets 7 first.
- Straight walks of 300 frames (the fresh budget's attempt 3) did not bring 4, 5 or 6 into range in any of 8 directions. So either the walk speed is too low for these distances, or walls stop the walk. Routes need distances per axis.

### Attempt 2 plan (one push)
The steering probes 28b–28e are removed (definitions in `de91358`); 28a stays as the snapshot keeper. Two new groups:
- **`save-boot-28f-axis-<k>`** for k = 4, 5, 6, 8, 9, 7: the sign of |model k − player| along PosX, and along PosY, minus 512, 1024, 2048 and 4096 field units (a `near` check with the other coordinate set to the player's own). This gives each candidate's offset per axis within a factor of 2, for a two-leg route along the diagonals.
- **`save-boot-28g-talk-<dir>`**, 8 directions (the four pads and the four diagonals): walk with a Circle edge every 8 frames **until window 1 opens** (`win_wait`, timeout 600), then wait for window 1 to read 6 (`done_wait`, timeout 300). Reports window 1's pointerEnabled `ptr1` (1 is an ask) and raw `ptr0`, `w0` and `w2`, which survive a timeout. `n7` says whether model 7, #224's plain message, is the one in range. The fresh budget's sweeps in this field watched only window 0, and #224 showed this field's talk uses window 1. So these are the first sweeps here that could see a window-1 talk.

What decides attempt 3 (the last in this budget):
- a sweep with `ptr1` 1: an ask. Attempt 3 adds the acceptance chain (Down, Up, Circle; pointerY moves by one line and back; rerun) on that route.
- a sweep with `win_wait` > 0, `ptr1` 0 and `n7` 1: a different model's plain message. Press through it and look for an ask after it.
- no new talk: attempt 3 walks a two-leg route to the nearest candidate from 28f's brackets.

Tier 2 count with this push: 124 of 128.

### Attempt 2 results (`2b32561`, tier2: 111 pass, 13 fail; every fail is a diagnostic; eval step 9.8 min)
`save-boot-28a`: passed, cnt 10. Every earlier scenario passed unchanged.

Axis brackets (28f; sign of |model − player| along one axis minus 512 × n, for n = 1, 2, 4, 8; sides from attempt 1):

| model | ax n=1,2,4,8 | ay n=1,2,4,8 | \|Δx\| | \|Δy\| | side (x, y) | world direction | pad |
|---|---|---|---|---|---|---|---|
| 4 | − − − − | + + − − | < 512 | 1024–2048 | −, − | mostly −y | down+left |
| 5 | + − − − | + − − − | 512–1024 | 512–1024 | −, + | −x +y | up |
| 6 | − − − − | + + − − | < 512 | 1024–2048 | +, − | mostly −y | down+left |
| 7 (talker) | − − − − | + − − − | < 512 | 512–1024 | +, − | mostly −y | (down reaches it) |
| 8 | − − − − | + + − − | < 512 | 1024–2048 | −, + | mostly +y | up+right |
| 9 | − − − − | + + + − | < 512 | 2048–4096 | +, − | mostly −y | down+left |

Talk sweeps (28g, Circle edge every 8 frames until window 1 opens, timeout 600):

| direction | win_wait | done_wait | ptr1 | n7 | other values |
|---|---|---|---|---|---|
| down | 372 | 28 | 0 | −1 | ptr0 0, w0 0, w2 0 |
| the other 7 | 0 (timeout) | 0 | 0 | 0 | all 0 |

Reading:
- **Down is model 7's plain message again** (`ptr1` 0, n7 −1), as in #224.
- **The other seven sweeps timed out, and the timeout zeroed every value**, including the raw ones the plan expected to survive (a timed-out wait stops the script, `runner/format2.js` `play`). So they say only that window 1 did not open within 600 frames. They say nothing about window 0.
- **Model 5 is the nearest candidate** (both axes 512–1024, along the up diagonal). Models 4, 6 and 8 lie 1024–2048 along one axis, and 9 farther.
- Model 7 is in range after 300 frames of down (fresh budget attempt 3). So a walk covers very roughly 2–3 field units a frame per axis (an estimate; nothing measured it). At that speed, 600 frames of up should pass model 5. The up sweep found no window-1 talk, so either a wall stops the walk, or model 5's talk uses window 0, or it has no talk at this progress value.

### Attempt 3 plan (the last in this budget; one push)
28f and 28g are removed (definitions in `2b32561`); 28a stays. New group **`save-boot-28h-route-<name>`**, 13 fixed routes from the snapshot. Each holds its pad legs for a fixed number of frames **with no Circle**, waits 10 frames, presses Circle for 4 frames and waits 40. No step waits on a condition, so nothing can time out and zero the values. Metrics (8 at most): `w0`, `w1` (raw window state; 6 is a message waiting), `ptr0`, `ptr1` (raw pointerEnabled; 1 is an ask), `n<k>` for each target (talk rule's distance half, −1 in range), and `ay<k>` / `ax<k>` (sign of |model − player| along that axis minus 256) while room is left.

| route | target | legs |
|---|---|---|
| 5-up-150 / 250 / 350 / 450 | 5 | up 150 / 250 / 350 / 450 |
| 5-ul-up | 5 | up+left 100, then up 200 |
| 5-ur-up | 5 | up+right 100, then up 200 |
| 8-ur-300 / 450 / 600 | 8 | up+right 300 / 450 / 600 |
| 46-dl-300 / 450 / 600 | 4 and 6 | down+left 300 / 450 / 600 |
| 9-dl-1000 | 9 | down+left 1000 |

What it tells:
- a route with `ptr0` or `ptr1` 1: an ask. The acceptance chain (Down, Up, Circle; pointerY moves one line and back; rerun) goes on that route. That is a new attempt, so it needs a new budget or a follow-up issue.
- a route with `n<k>` −1 and a window at 6 but pointerEnabled 0: a plain message from that model. Pressing through it is the next step.
- `n<k>` −1 and both windows 0: in range but no talk (facing, or no talk handler at this progress value).
- no `n<k>` −1: the axis signs over the lengths show how far each route got, and whether it stalls (a wall).

Tier 2 count with this push: 123 of 128.

### Attempt 3 results (`6512c27`, tier2 run 463: 110 pass, 13 fail; every fail is a route diagnostic; eval step 17.4 min)
Recorded 2026-11-24 from the `eval` job log. Every earlier scenario passed unchanged, `save-boot-28a` included.

| route | w0 | w1 | ptr0 | ptr1 | n (target) | axis signs (vs 256) |
|---|---|---|---|---|---|---|
| 5-up-150 | 0 | 0 | 0 | 0 | n5 +1 | ax5 +1, ay5 +1 |
| 5-up-250 / 350 / 450 | 0 | 0 | 0 | 0 | n5 +1 | ax5 +1, ay5 −1 |
| 5-ul-up | 0 | 0 | 0 | 0 | n5 +1 | ax5 +1, ay5 −1 |
| 5-ur-up | 0 | 0 | 0 | 0 | n5 +1 | ax5 +1, ay5 −1 |
| 8-ur-300 / 450 / 600 | 0 | 0 | 0 | 0 | n8 +1 | ax8 −1, ay8 +1 |
| 46-dl-300 / 450 / 600 | 0 | 0 | 0 | 0 | n4 +1, n6 +1 | ay4 +1, ay6 +1 |
| 9-dl-1000 | 0 | 0 | 0 | 0 | n9 +1 | ax9 +1, ay9 +1 |

Reading:
- **No route opened a window, and no target came into talk range.** No ask was seen.
- Model 5: from 250 frames of up on, Δy is within 256 but Δx stays above 256, and nothing changes up to 450 frames, nor with an up+left or up+right first leg. The walk most likely stalls against a wall short of model 5 (a hypothesis: the position itself is not reported).
- Model 8: the same signs at 300, 450 and 600 frames of up+right (Δx within 256, Δy above). Again a stall, most likely.
- Models 4 and 6: Δy stays above 256 at 300, 450 and 600 frames of down+left. A stall again.
- So in mds7st1, straight and two-leg pad walks from the save's start point stop before every candidate except model 7, whose message is plain.

## Blockers after the third budget (2026-11-24)
The third budget (owner, 2026-11-23) is spent: 3 + 3 + 3 attempts. What is known:
1. The mds7st1 window-1 lead is model 7's plain one-page message (#224), not an ask.
2. The other talkable models in mds7st1 (4, 5, 6, 8, 9) are out of reach of pad walks from the generated save's start point: walks stall short of them (attempt 3).
3. Earlier budgets: mktinn and md8_1 have no talkable model at progress 6; md1_2, nmkin_1 and mds7 have talkable models that straight walks don't reach.

What could unblock it (each a new attempt budget, which needs the owner; rule 11's one agent-default budget is used):
- **A walkmesh-aware route:** read the field's walkmesh triangles in the sandbox and report only a route (pad legs) to a talkable model, never the mesh. This is the same capability #120's third budget would build for md1_1, so it should be built once, there or as its own issue.
- **A generated save placed next to a talkable model** (a different start position in the savemap), if the savemap's field position fields are confirmed.
- **A known ask from the owner's play memory** (a field, an NPC and a progress value), as #120's route hint did.

The diagnostics (generator `runner/test/unit/choice-cursor-scenarios.js`, its test and the 28* scenarios) are not merged; their definitions are in `de91358`, `2b32561` and `6512c27` on branch `issue-168-choice-cursor-3`.

## Fourth budget (owner, 2026-11-26): routed walks
The third budget's blocker was that pad walks stall short of every talkable model. The route tooling from #120 (PR #282: walkmesh reader, format 2 `route` step with `talk`, `detour`, `patience`) steers along the walkmesh instead, so routed walks come first.

Address note: window i's pointerEnabled is g_WindowData 0x80083274 + 0x30·i + 0x1A (window 1: 0x800832BE, as `save-boot-19a` reads it), and pointerY is + 0x26. The 0x800832BA in two issue comments was a 0x2C-stride slip in the comments.

### Attempt 1 plan (one push, 2 scenarios; Tier 2 at 128 of 128)
New route option `ask` (with `talk`): the talk phase checks, before each press on a waiting window, whether a window is in state 6 with pointerEnabled 1 (`askWindow`, `semantic/walkmesh.js`). `'note'` records the first such window as the `ask` report (index + 1) and presses on, which picks the pointed option; `'stop'` records it and ends the talk there, leaving the choice open for the acceptance steps. Tier 1: `route.test.js` (toy talker with a choice window).

Probes (generator `runner/test/unit/choice-route-scenarios.js`), each chaining routes to its field's talkable models with `talk: 600, ask: 'note'`:

| probe | save (field) | models, in order | metrics |
|---|---|---|---|
| `save-boot-32a-choice-route-mds7st1` | disc1-mds7st1 (144) | 5, 8, 4, 6 | t5 a5 t8 a8 t4 a4 t6 a6 |
| `save-boot-32b-choice-route-nmkin1` | disc1-nmkin-1 (120) | 2, 3, 4, 5 | t2 a2 t3 a3 t4 a4 t5 a5 |

t<k>: frames until a window opened in model k's talk (0: none). a<k>: the window that showed a choice (index + 1; 0: none). Model 7 in mds7st1 is #224's plain message; model 9 is the farthest and is left out.

What decides attempt 2:
- some a<k> > 0: an ask. Attempt 2 is the acceptance on that route: `ask: 'stop'`, then Down, Up, Circle, reading that window's pointerEnabled and pointerY (pointerY + 16, then back; the window closes), with a rerun.
- t<k> > 0 and a<k> 0 everywhere: plain messages only. Try the remaining models (mds7st1 9, nmkin_1 6, md1_2 1-3, mds7 1).
- t<k> 0 everywhere: no talk opened; add `outcome` reports to see whether the routes reach the models.

### Attempt 1 results (`05b1ffa`, tier2-eval run 46066373496: 128 pass, 0 fail)
| probe | metrics |
|---|---|
| `save-boot-32a-choice-route-mds7st1` | t5 a5 t8 a8 t4 a4 t6 a6 = all 0 |
| `save-boot-32b-choice-route-nmkin1` | t2 a2 t3 a3 t4 a4 t5 a5 = all 0 |

Every other scenario passed unchanged.

Reading: no routed talk opened any window, so no ask was seen. The talk phase runs only when a route ends `reached` or `stuck` (`runner/route.js`), so either every route ended another way (timeout, no goal, no path, left the field) or the talk taps never opened a window. Which one is unknown: the probes reported no `outcome`. No Tier 2 scenario has routed to a **model** goal before (#120's routes use gateway goals), so the model goal itself is untested in Tier 2.

### Attempt 2 plan (one push, the same 2 slots)
Following attempt 1's decision list ("t<k> 0 everywhere: add `outcome` reports"). Each route step now reports o<k> (`outcome`), r<k> (`remain`: triangles left on the path, 1 in a goal triangle, 0 no path), t<k> and a<k>, so 8 metrics fit two models per probe:

| probe | models, in order | metrics |
|---|---|---|
| `save-boot-32a-choice-route-mds7st1` | **7 (control)**, 5 | o7 r7 t7 a7 o5 r5 t5 a5 |
| `save-boot-32b-choice-route-nmkin1` | 2, 3 | o2 r2 t2 a2 o3 r3 t3 a3 |

Model 7 is the control: #224 opened its plain message (window 1) by walking down and pressing Circle, so a working model route plus talk phase must give o7 1 or 2 and t7 > 0.

What decides attempt 3 (the last in this budget):
- some a<k> > 0: the acceptance on that route (`ask: 'stop'`, then Down, Up, Circle; pointerY + 16 and back; the window closes; rerun).
- control t7 > 0, the others reached with t 0: those models don't talk at this progress; try mds7st1 9, nmkin_1 4-6.
- o<k> 6 (no goal) or 7 (no path), or r<k> 0: the model goal is wrong (model index, or its triangle); fix `routeGoal` for models in Tier 1 first.
- o<k> 3 (timeout) with r<k> > 1: the walk stalls; raise `detour`/`patience` or add `nudge`.
- control o7 1/2 with t7 0: the talk phase never opens window 1 for model 7 (facing or tap timing); compare with #224's walk-down-then-Circle.

### Attempt 2 results (`e2316fa`, tier2-eval run 46109230496: 128 pass, 0 fail)
| probe | o | r | t | a | o | r | t | a |
|---|---|---|---|---|---|---|---|---|
| `32a` mds7st1 (7, then 5) | o7 **4** (left) | r7 6 | t7 0 | a7 0 | o5 **7** (no path) | r5 0 | t5 0 | a5 0 |
| `32b` nmkin_1 (2, then 3) | o2 **3** (timeout) | r2 6 | t2 0 | a2 0 | o3 **3** (timeout) | r3 9 | t3 0 | a3 0 |

Every other scenario passed unchanged. The `web` job failed once on the webkit speed test (2x ratio 1.65, a wall-clock check, no `web/` file changed since `05b1ffa`, where it passed); its one re-run passed.

Reading:
- **The control did not talk.** The route to model 7 ended `left`: gameState left field mode mid-walk with 6 triangles still to go (a scene, a menu or an event; which one is unknown). The probe's final check (still field 144) passed, so the game came back to the same field. Then model 5 had no path from where the player stood (r5 0). A route without `scene` stops at the first non-field frame, so routed talks in mds7st1 never got as far as the talk phase.
- **nmkin_1: the walks never arrive.** Both routes used all 1800 frames with 6 and 9 triangles left, without a stall long enough to count as `stuck` (patience 90). So the player kept moving without reaching the goal: slow progress, or going back and forth.

### Attempt 3 plan (the last in this budget; one push, the same 2 slots)
- **Scene drives:** every route step gets `scene: 1200` (#120 budget 4: press Interact through waiting windows, wait out other game modes, re-read the walkmesh and re-plan). A route no longer ends `left`.
- **Choice windows in drives:** `runner/route.js` now notes a choice window (`askWindow`) during a scene drive when the step has `ask`, so a choice met on the way is not missed. Tier 1: `route.test.js`, "notes a choice window met in a scene drive" (fails with the change removed).
- **Nudges and a longer walk:** `nudge: 300` (on a stall, tap Interact facing the way), timeout 3600 (was 1800).
- Metrics: 32a o7 **s7** (smode: the first other game mode a drive saw, in place of r7) t7 a7 o5 r5 t5 a5; 32b unchanged (o r t a for 2 and 3).

Pass for #168 needs an ask *and* the acceptance chain (Down, Up, Circle; pointerY moves one line and back; rerun), which these probes don't run. So attempt 3 can at best find an ask: some a<k> > 0 names the route for the acceptance, which then needs a new budget or a follow-up issue. If no a<k> > 0, the budget ends: record the blockers on #168 and leave it `status:blocked`, keeping no probe (the two slots go back).

### Attempt 3 results (`154c798`, tier2-eval run 46110672255: 128 pass, 0 fail)
| probe | | | | | | | | |
|---|---|---|---|---|---|---|---|---|
| `32a` mds7st1 (7, then 5) | o7 **3** (timeout) | s7 **2** (battle) | t7 0 | a7 0 | o5 **5** (no mesh) | r5 0 | t5 0 | a5 0 |
| `32b` nmkin_1 (2, then 3) | o2 3 | r2 6 | t2 0 | a2 0 | o3 3 | r3 9 | t3 0 | a3 0 |

Every other scenario passed unchanged; CI green (the `web` job passed first time).

Reading:
- **mds7st1: a random battle.** The first other game mode a scene drive saw on the way to model 7 was gameState 2 (battle). A drive only waits out other modes, so nothing fought the battle, and the route used its 3600 frames in it; model 5's route then found no field walkmesh (still in battle). This also explains attempt 2's `left` (o7 4): the walk was interrupted by an encounter, not by a scene.
- **nmkin_1: no change at all.** o, r and t are identical to attempt 2, so neither nudges nor the doubled timeout moved the walk any closer: the player is held somewhere along the path (r2 6, r3 9) without stalling long enough to count as stuck, or keeps re-entering the same triangles.
- **No ask was seen in any attempt of this budget.**

The two probes are removed (definitions in `154c798`, generator `runner/test/unit/choice-route-scenarios.js` in the same commit), so the two Tier 2 slots go back. The tooling stays: `askWindow()` / `ROUTE_WATCH.pointers` (`semantic/walkmesh.js`), the route option `ask` and the scene-drive ask note (`runner/route.js`), with their Tier 1 tests in `route.test.js`.

## Blockers after the fourth budget (2026-11-28)
1. **mds7st1 has random encounters on the routes to its talkable models.** A route needs to win (or flee) a battle and resume. #297 (#120 stretch 3, open) adds a `battle` route option; once it is on main, a mds7st1 route with `battle` plus `scene` can try models 7 and 5 again.
2. **nmkin_1's routes to models 2 and 3 don't progress** with the current steering (identical outcomes at 1800 and 3600 frames, with or without nudges). Diagnosing it needs per-leg reports (`legs`, `block`, `near`) on one route, not a talk probe.
3. **Still no known ask location.** All four budgets tried NPC talks at arbitrary progress values. What would unblock it fastest: a documented field + progress value + NPC for an ask (e.g. an innkeeper or a story choice), from the owner's play memory or a source.

Next step for whoever picks #168 up (it needs a new attempt budget, which is the owner's call: the third and fourth budgets were owner-granted): rerun the mds7st1 probe once #297's `battle` option lands, using the generator in `154c798` with `battle` added and the two slots it needs.

# Fifth budget (owner, 2026-11-29; ready 2026-12-02)
Prerequisite done: #297's route `battle` option and `meshFallback` are on main (#120 stretch 3 won md1_2's random battle with Circle groups).

## Attempt 1 plan (one push, 3 scenarios; Tier 2 at 134 of 192)
Blocker 1 above: mds7st1's routes ran into a random battle and timed out in it. The probe generator from `154c798` is restored (`runner/test/unit/choice-route-scenarios.js`, test `choice-route.test.js`) with:
- `battle: [['circle'], ['circle']]` and `meshFallback: true` on every route (as `segments/touch-3-md1-2-gw1.json`);
- `scene: 6000` (was 1200; a battle plus its result screens can outlast 1200 frames) and `timeout: 12000` (was 3600);
- every talkable model in mds7st1 (TalkOff 0: 4, 5, 6, 7, 8, 9), two per probe, model 7 (#224's plain message) first as the control.

| probe | models, in order | metrics |
|---|---|---|
| `save-boot-34a-choice-route-mds7st1-7-5` | 7 (control), 5 | o7 b7 t7 a7 o5 b5 t5 a5 |
| `save-boot-34b-choice-route-mds7st1-8-4` | 8, 4 | o8 b8 t8 a8 o4 b4 t4 a4 |
| `save-boot-34c-choice-route-mds7st1-6-9` | 6, 9 | o6 b6 t6 a6 o9 b9 t9 a9 |

o<k>: route outcome (1 reached, 2 stuck, 3 timeout, 4 left, 5 no mesh, 6 no goal, 7 no path). b<k>: battles fought on the way. t<k>: frames until a window opened. a<k>: the choice window (index + 1).

What decides attempt 2:
- some a<k> > 0: an ask. Attempt 2 is the acceptance on that route: `ask: 'stop'`, then Down, Up, Circle, reading that window's pointerEnabled and pointerY (+16, then back; the window closes), with a rerun.
- control t7 > 0 and every other t<k> > 0 with a<k> 0: mds7st1 has plain messages only at progress 6; move on to nmkin_1 (blocker 2, per-leg diagnostics) or another progress value.
- t7 0 with b7 > 0: battles still stop the route (check o7: 3 timeout means a battle was not won; read `smode`/`battles` next).
- o<k> 7 (no path) for a model: that model is unreachable from the start point; drop it.

### Attempt 1 results (`ef00472`, tier2: 134 pass, 0 fail)
| probe | | | | | | | | |
|---|---|---|---|---|---|---|---|---|
| `34a` (7, then 5) | o7 **5** (no mesh) | b7 **1** | t7 0 | a7 0 | o5 **5** | b5 0 | t5 0 | a5 0 |
| `34b` (8, then 4) | o8 **7** (no path) | b8 0 | t8 0 | a8 0 | o4 **7** | b4 0 | t4 0 | a4 0 |
| `34c` (6, then 9) | o6 **7** | b6 0 | t6 0 | a6 0 | o9 **7** | b9 0 | t9 0 | a9 0 |

Every other scenario passed unchanged; CI green.

Reading:
- **The battle option works as far as fighting:** model 7's route met one random battle and fought it (b7 1). It did not time out in battle, as the fourth budget's attempt 3 did.
- **After the battle the walkmesh stays unreadable:** the re-plan after the scene drive ended `noMesh` (o7 5), so for at least 600 frames neither the two sources together nor `meshFallback`'s single sources gave a consistent mesh with the player in range. Model 5's route then started with no mesh either (o5 5). Which check fails (mfail) was not reported.
- **Models 8, 4, 6 and 9 have no path from the start point** (o 7, before any walking): their triangles are not connected to the player's on the walkmesh (locked or not). They are dropped.

## Attempt 2 plan (one push, 2 scenarios)
- `save-boot-34a-choice-route-mds7st1-7`: model 7 alone, reporting o7 b7 s7 **mf7 mw7 mp7** t7 a7, so the post-battle failure names its check (`replanCode`: 1 header, 2 walkmesh, 3 count, 4 pointers, 5 no player, 6 triangle out of range; 7/8 a fallback source used).
- `save-boot-34b-choice-route-mds7st1-5`: model 5 alone, straight from the start (no battle before it), reporting o5 b5 r5 s5 mf5 mw5 t5 a5.

What decides attempt 3 (the last in this budget):
- some a<k> > 0: the acceptance on that route (`ask: 'stop'`, Down, Up, Circle, rerun), or a follow-up budget if one push can't hold it.
- mf7 5/6 (no player, or the player out of range) after the battle: the player's triangle is read before the field has placed the player; wait for the field's own settle (loading 2) and the player before re-planning (a `runner/route.js` change with a Tier 1 test).
- mf7 1-4 with no fallback: the walkmesh pointers are not set up again after a battle in this field; re-read only after a fresh field load, or route model 7 again from a fresh boot with a different battle outcome.
- o5 1/2 with t5 > 0 and a5 0: model 5 talks but asks nothing; mds7st1 has no ask at progress 6 among reachable models. The budget ends with that as the finding.

### Attempt 2 results (`fd06dfd`, tier2: 133 pass, 0 fail)
| probe | | | | | | | | |
|---|---|---|---|---|---|---|---|---|
| `34a` model 7 | o7 **5** (no mesh) | b7 **1** | s7 **2** (battle) | mf7 **2** | mw7 **600** | mp7 **75** | t7 0 | a7 0 |
| `34b` model 5 | o5 **7** (no path) | b5 0 | r5 0 | s5 0 | mf5 0 | mw5 0 | t5 0 | a5 0 |

Reading:
- **After the battle, the walkmesh read fails with error 2 (`walkmesh`) for the whole 600-frame wait**, back in field mode, with the player on triangle 74 (mp7 75). `meshFallback` only covers error 4 (the two sources disagree), so it did not apply. This is a route-tooling gap that #120 can meet too: after a battle in mds7st1 the walkmesh block itself does not read as valid within 600 frames. Not investigated further here (it is not on the way to an ask: see the next point).
- **Model 5 has no path from the start either** (o5 7 before any walking; attempt 1's o5 5 hid that). So in mds7st1 at progress 6 the only model reachable from the generated save's start is **model 7**, whose talk is #224's plain one-page message. **mds7st1 has no reachable ask.** Fixing the post-battle walkmesh read would only reach model 7 again.

## Attempt 3 (the last in this budget): to plan
mds7st1 is closed as an ask source. Candidates, in the order the issue's contract names them:
1. **Kalm, from the world map.** `disc1-wm1-kalm` + held Up ends in field mode (#140, measured; that it is Kalm is a hypothesis). A probe there would first have to report the field ID and which models are talkable (as the fresh budget's attempt 2 did for five fields) before it can route to one, so it needs one diagnostic push and leaves no push for the acceptance. Two Tier 2 cycles would be needed: this is a candidate for a new budget rather than the last attempt of this one.
2. **nmkin_1** (blocker 2 of the fourth budget): its routes to models 2 and 3 never arrive; it needs per-leg diagnostics first.
3. A documented ask location (field + progress + NPC) from a reference, which would let attempt 3 go straight to the acceptance.

Recommendation for whoever takes attempt 3: spend it on candidate 1 as a combined probe (enter the field from `disc1-wm1-kalm`, report `map_cur`, then route with `ask: 'note'` to models 1-4 in two scenarios), so that a found ask names its route for a follow-up acceptance issue, and close the budget with that finding either way.

## Attempt 3 plan (the last in this budget; one push, 4 scenarios)
Candidate 1 as a combined probe. The two mds7st1 probes (34a, 34b) are removed. Each new probe boots `disc1-wm1-kalm` on the world map, closes the entry window (Circle ×4 a second apart, 120 frames) and holds Up for 120 frames, exactly as #140's `save-boot-7i` (measured: ends in field mode). It then waits for the field's settle, reports the field entered (`map_cur`) and routes to one model, with the same limits, `battle`, `meshFallback` and `ask: 'note'` as attempts 1-2. One model per probe keeps within 8 metrics and starts every route from the same entry point.

| probe | model | metrics |
|---|---|---|
| `save-boot-35a-choice-route-kalm-1` | 1 | map_cur field_ok o1 r1 b1 t1 a1 |
| `save-boot-35b-choice-route-kalm-2` | 2 | map_cur field_ok o2 r2 b2 t2 a2 |
| `save-boot-35c-choice-route-kalm-3` | 3 | map_cur field_ok o3 r3 b3 t3 a3 |
| `save-boot-35d-choice-route-kalm-4` | 4 | map_cur field_ok o4 r4 b4 t4 a4 |

field_ok checks game_state 1 at the end (still in field mode). Model indices are untested guesses for an unknown field (model 0 is usually the player).

What the results mean (this closes the fifth budget either way):
- some a<k> > 0: an ask at Kalm's entry field, with its route. File the acceptance (`ask: 'stop'`, Down, Up, Circle, pointerY +16 and back, rerun) as the next step on #168, from that probe.
- t<k> > 0 with a<k> 0: plain talks only; record which models talk.
- o<k> 6/7 (no goal or no path) for every model, or field_ok 0: the entry field's models are not reachable from the entry point, or the entry leaves field mode; record map_cur and stop.

### Attempt 3 results (`6e9dc6c`, tier2: 131 pass, 4 fail; the fails are these probes)
| probe | map_cur | field_ok | o | r | b | t | a |
|---|---|---|---|---|---|---|---|
| `35a` model 1 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `35b` model 2 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `35c` model 3 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `35d` model 4 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |

Reading:
- **No probe left the world map.** map_cur stays 2 (the world location), the end check reads game_state other than 1, and every route is "not run" (o 0): the wait for field mode after the held Up timed out, which stops the script.
- **Likely cause (hypothesis, not measured):** the entry script pressed Circle ×4 as soon as the world loop started, but window 0 only reaches state 6 after about 600 frames (`save-boot-7h`), and `save-boot-7-world-kalm` waits 600 frames before its Circles. The presses probably landed before the window opened, so the window then held the player and Up did nothing. #140's `7i` (Circle ×4, 120 frames, Up 120) is not on main, so its exact timing could not be checked. The generator at this PR's last commit with probes adds the 600-frame wait; that fix has not run in Tier 2.

## Blockers after the fifth budget (2026-12-02)
The fifth budget is spent (3/3). No choice window has been reached in five budgets.
1. **mds7st1 is closed as an ask source** at progress 6: only model 7 is reachable from the generated save's start, and its talk is a plain message (attempts 1-2). After a battle there, the walkmesh read fails with error 2 for 600 frames, which `meshFallback` does not cover (a route-tooling gap #120 may meet).
2. **Kalm was not reached:** attempt 3's world-map entry never left the world map, probably because of the entry timing above. The corrected generator is ready to restore.
3. **Still no known ask location** (field + progress + NPC). nmkin_1's routes still don't progress (fourth budget).

Sixth budget (agent default under Trip mode rule 11, 2026-12-02; every earlier budget was owner-granted, so this is the issue's one agent-granted budget). Attempt 1: restore `runner/test/unit/choice-route-scenarios.js` and `choice-route.test.js` from `4f99bcd` (this PR's last probe commit, with the 600-frame wait), regenerate, and push the four Kalm probes as attempt 1.

# Sixth budget (agent default, Trip mode rule 11, 2026-12-02; started 2026-12-03)
The issue's one agent-granted budget (every earlier one was owner-granted).

## Attempt 1 plan (one push, 4 scenarios)
The fifth budget's attempt 3 probes again, from the generator at `4f99bcd` (PR #325): the world-map entry now waits 600 frames before its four Circles, so it is exactly #140's measured `save-boot-7i` (600 frames, Circle ×4 a second apart, 120 frames, Up for 120 frames; that ended in field mode). A new Tier 1 check in `choice-route.test.js` fails if a world probe presses Circle before a 600-frame wait.

| probe | model | metrics |
|---|---|---|
| `save-boot-35a-choice-route-kalm-1` | 1 | map_cur field_ok o1 r1 b1 t1 a1 |
| `save-boot-35b-choice-route-kalm-2` | 2 | map_cur field_ok o2 r2 b2 t2 a2 |
| `save-boot-35c-choice-route-kalm-3` | 3 | map_cur field_ok o3 r3 b3 t3 a3 |
| `save-boot-35d-choice-route-kalm-4` | 4 | map_cur field_ok o4 r4 b4 t4 a4 |

What decides attempt 2:
- some a<k> > 0: an ask at the entered field, with its route. Attempt 2 is the acceptance from that probe (`ask: 'stop'`, Down, Up, Circle; pointerEnabled 1, pointerY +16 and back, the window closes; rerun).
- field_ok 1 and t<k> > 0 with a<k> 0: plain talks only; record map_cur and the talking models, then try models 5-8 there.
- field_ok 1 with o<k> 6/7 for every model: the entry field's models are not reachable from the entry point; record map_cur and move one field on.
- field_ok 0 again: the entry itself differs from 7i (compare with `save-boot-7-world-kalm`); diagnose the entry, not the routes.

### Attempt 1 results (`2aba190`, tier2: 135 pass, 0 fail)
| probe | map_cur | field_ok | o | r | b | t | a |
|---|---|---|---|---|---|---|---|
| `35a` model 1 | 335 | **1** | 1 (reached) | 50 | 0 | **150** | 0 |
| `35b` model 2 | 335 | **1** | 1 (reached) | 50 | 0 | **150** | 0 |
| `35c` model 3 | 335 | **1** | 2 (stuck) | 5 | 0 | 0 | 0 |
| `35d` model 4 | 335 | **1** | 2 (stuck) | 5 | 0 | 0 | 0 |

Reading:
- **The entry fix works:** with the 600-frame wait, every probe left the world map into **field 335** and stayed in field mode. So the fifth budget's attempt 3 failed on timing, as hypothesised. That field 335 is Kalm remains a hypothesis (no game text read).
- **Models 1 and 2 talk, with no choice:** both routes ended reached, a window opened 150 frames into the talk, and no window waited in state 6 with its pointer enabled.
- **But their metrics are identical, and r 50 contradicts "reached"** (50 triangles left on the path to the goal when the route ended). One possible reading (hypothesis): the route ended "reached" by a scene drive or a talk range test that a re-plan then disagreed with, or a scene window (not the model's talk) opened at frame 150. Attempt 2 adds p<k> (path length at the start) to tell these apart.
- **Models 3 and 4 were stuck 5 triangles short**, with no window.

## Attempt 2 plan (one push, 4 scenarios)
Models 5, 6, 7 and 8 in field 335, one per probe from the same entry, each reporting map_cur, field_ok, o, **p** (new: planned path length at the start), r, b, t, a. Decides attempt 3 (the last in this budget):
- some a<k> > 0: the acceptance from that probe (`ask: 'stop'`, Down, Up, Circle, rerun).
- otherwise: record which models talk; if p<k> shows "reached" with p > 1 and r > 1 again, the reached test is suspect and attempt 3 checks models 1-2's talk with per-leg diagnostics; else move one field on and close the budget with the finding.

### Attempt 2 results (`6065167`, tier2: 135 pass, 0 fail)
| probe | map_cur | field_ok | o | p | r | b | t | a |
|---|---|---|---|---|---|---|---|---|
| `35a` model 5 | 335 | 1 | 2 (stuck) | 53 | 5 | 0 | 0 | 0 |
| `35b` model 6 | 335 | 1 | 1 (reached) | 23 | 2 | 0 | **22** | 0 |
| `35c` model 7 | 335 | 1 | 1 (reached) | 12 | 2 | 0 | **22** | 0 |
| `35d` model 8 | 335 | 1 | 1 (reached) | 23 | 1 | 0 | **22** | 0 |

Reading:
- **Models 6, 7 and 8 talk, with no choice** (a window 22 frames into the talk; none waited in state 6 with its pointer on).
- **Model 5 is stuck 5 triangles short, like models 3 and 4.** Three models stopping 5 triangles from their goals suggests one shared obstacle on the way (hypothesis: a locked triangle or an NPC in the way).
- "Reached" with r 1-2 is normal (the talk range is reached before the goal triangle). Models 1-2's r 50 with t 150 is still unexplained; p (path at start) was 53 for model 5, so r 50 means models 1-2 hardly moved before the route counted them reached (hypothesis: they stand near the entry, or walk to the player).
- **Field 335 has no ask among its reachable models (1, 2, 6, 7, 8).**

## Attempt 3 plan (the last in this budget; one push, 8 scenarios)
Leave field 335 through a gateway, then talk in the next field (a building such as an inn is the kind of place an ask is expected; which field each gateway leads to is unknown). Each probe: the same entry, a route to gateway g (0-3) with the same limits, battles and scene drives (metric g: its outcome; a gateway route cannot `ask: 'note'`, which the loader ties to a talk), the field settle, then a routed talk with `ask: 'note'` to model 1 or 2. Metrics: map_cur (the last field entered), g, o, b, t, a. Check: field mode at the end.

| probes | gateway | models |
|---|---|---|
| `35a`, `35b` | 0 | 1, 2 |
| `35c`, `35d` | 1 | 1, 2 |
| `35e`, `35f` | 2 | 1, 2 |
| `35g`, `35h` | 3 | 1, 2 |

What the results mean (this closes the sixth budget either way):
- some a > 0: an ask, with its full route. The acceptance (`ask: 'stop'`, Down, Up, Circle, rerun) is the next step, under a new budget (owner's call).
- t > 0, a 0: plain talks; record map_cur per gateway.
- g 6 (no such gateway) or a probe fails (the gateway leads back to the world map, so the settle times out): record it.

### Attempt 3 results (`0763e08`, tier2: 137 pass, 2 fail; the fails are probes 35c and 35d)
| probe | gateway | g | map_cur | o | b | t | a |
|---|---|---|---|---|---|---|---|
| `35a` model 1 | 0 | 1 (reached) | **329** | 7 (no path) | 0 | 0 | 0 |
| `35b` model 2 | 0 | 1 | 329 | 7 | 0 | 0 | 0 |
| `35c` model 1 | 1 | **2 (stuck)** | 335 | 0 (not run) | 0 | 0 | 0 |
| `35d` model 2 | 1 | 2 | 335 | 0 | 0 | 0 | 0 |
| `35e` model 1 | 2 | 1 | **328** | 2 (stuck) | 0 | 0 | 0 |
| `35f` model 2 | 2 | 1 | 328 | 2 | 0 | 0 | 0 |
| `35g` model 1 | 3 | 1 | 328 | 1 (reached) | 0 | 0 | 0 |
| `35h` model 2 | 3 | 1 | 328 | 1 | 0 | 0 | 0 |

Reading:
- **Field 335's gateways:** 0 leads to field 329; 2 and 3 both lead to field 328; the route to 1 is stuck (the field never changed, so the settle timed out and the end check failed, which is expected for a diagnostic).
- **Field 329:** models 1 and 2 have no path from the arrival point.
- **Field 328:** models 1 and 2 are reached from gateway 3's arrival (stuck from gateway 2's), but the talk opened **no window** in 600 frames (t 0). Either those models have no talk script at this progress value, or TalkOff is set (not read: the talkable-model scan was not run for 328). Hypothesis only.
- No ask anywhere.

## Blockers after the sixth budget (2026-12-03)
The sixth budget (the issue's one agent-granted budget) is spent (3/3). Six budgets have reached no choice window.
1. **The world-map entry works now:** with a 600-frame wait before the Circles, `disc1-wm1-kalm` + Up enters **field 335** every time (deterministic over 16 probes). This is the reusable result of this budget.
2. **Field 335 has no reachable ask:** models 1, 2, 6, 7, 8 talk plainly; 3, 4, 5 stop 5 triangles short.
3. **Neighbouring fields:** 329 (gateway 0) has no path to models 1-2; 328 (gateways 2, 3) has models 1-2 reachable but silent. Their talkable models were not scanned.
4. **Still no documented ask location** (field + progress + NPC). Blind probing of NPCs has not found one in six budgets; what would unblock it fastest is a reference for a specific ask (an innkeeper's "stay the night?" field and its NPC), or the owner's decision to stop pursuing #168 and leave `dialogue()`'s `choice: null`.

What a new budget would start with (owner's call): scan field 328's and 329's talkable models (as the fresh budget's attempt 2 did for five fields) from this entry, then route to the talkable ones. The generator at `0763e08` (PR #326) has the entry and the gateway step.

# Seventh budget (owner, 2026-12-03): the Beginner's Hall
Owner, in chat: "beginners hall might be a good candidate. There's a save point in that room iirc and lots of people with dialog options." Recorded on #168 as an owner-granted 3-attempt budget.

Field mapping (hypothesis): ff7-flat-wiki @ `638936503b1c` `docs/FF7/Field/Field_ID.md` lists `mds7_w1` (0x94, 148), `mds7_w2` (0x95, 149) and `mds7_w3` (0x96, 150) among the Sector 7 slums fields, with no descriptions. The Beginner's Hall being upstairs in the slums' weapon shop is recalled, not sourced, so all three are probed.

## Attempt 1 plan (one push, 24 scenarios)
- Saves `disc1-mds7-w1`, `-w2`, `-w3`: `disc1-mds7st1` with only the field ID changed (triangle 0, x 0x7FFF, progress 6, Cloud alone; #99 found this boot point works in five fields).
- `save-boot-36-choice-route-mds7-<w>-<k>`, models k = 1-8 per field, one per probe from the load. Each probe routes to model k's talk range with the usual limits, battles, `meshFallback` and scene drives, talks, and records the first window waiting in state 6 with its pointer enabled (`ask: 'note'`). Metrics: o, p, r, b, t, a. Check: still in that field.

What decides attempt 2:
- some a > 0: the acceptance from that probe (`ask: 'stop'`, then Down, Up, Circle; pointerEnabled 1, pointerY +16 and back, the window closes; rerun).
- a probe fails its field check, or every route ends 5-7 in a field: that save doesn't boot usefully there; record it.
- t > 0 with a 0 everywhere: plain talks only at progress 6; record which models talk, then consider another progress value for the hall.

### Attempt 1 results (`8f55ca2`, tier2: 147 pass, 8 fail; the fails are the w3 probes)
| field | model: o / p / r / t (a 0 everywhere, b 0 everywhere) |
|---|---|
| mds7_w1 (148) | 1: 7 (no path) · 2: 2 (stuck) / 0 / 9 / **87** · 3: 1 (reached) / 2 / 2 / **88** · 4-8: 2 (stuck) / 1 / 1 / 0 |
| mds7_w2 (149) | 1, 2, 6, 8: 2 / 0 / 14 / 0 · 3: 1 / 3 / 3 / **26** · 4: 1 / 0 / 10 / **26** · 5: 2 / 0 / 6 / 0 · 7: 1 / 2 / 2 / 0 |
| mds7_w3 (150) | every probe failed its field check before routing (o 0): the field did not load as 150 |

Reading:
- w1 models 2 and 3 and w2 models 3 and 4 open a window when talked to; no choice was noted.
- w1 models 4-8 end stuck in their goal triangle (p 1, r 1) but out of talk range: plausibly behind a counter (hypothesis).
- w3 did not load; attempt 2 reports where it ended.

## Finding: the route's talk picked asks before it could see them
Before attempt 2, the ask detection was checked against the reference (ff7-decomp@d4db3de `src/field/field_dialog.c`, reference only):
- A plain message (`FieldDialogUpdateStates`) waits in `WSTATE_TXT_DONE` (6) and never touches `pointerEnabled`.
- An ask (`FieldDialogAskUpdateStates`) enters 6 from the text state with `pointerEnabled` 0 (cleared when the window opens). Only the **next** update, in the 6 case, sets `pointerEnabled = 1`, and the **same** update closes the window on a Circle press, keeping the pointed option (the first one, as nothing moved it).
- `runner/route.js`'s talk phase and scene drive pressed Circle as soon as `windowWaiting` read 6. So for an ask they read state 6 with the pointer still 0 (`askWindow` 0), pressed, and the game picked the first option in the update that would have shown the pointer. **Every routed talk since the fourth budget would have missed an ask this way**, which fits the many "talks, no choice" results (t > 0, a 0).
- Fix: with `ask` set, a newly waiting window gets `ROUTE_ASK_LOOK` (3) idle frames before the press, and `askWindow` is read every one of them. Routes without `ask` keep their timing (the touch-playthrough chains are unchanged).
- Tier 1: the route tests' toy backend gains `lateAsk` (text types out in state 2, then 6 with the pointer off, the pointer on in the next frame, and Circle in that frame picks). The new talk-phase and scene-drive checks fail without the fix (27/29) and pass with it (29/29).

## Attempt 2 plan (one push, 22 scenarios)
- w1 and w2, models 1-8 again (16 probes), with the fix.
- Field 335 (sixth budget's world entry), models 1, 2, 6, 7, 8 again: they talked with no choice noted, so they may have asks too.
- w3: one probe with map_cur, game_state and loading, to say where the load ends.

What decides attempt 3: some a > 0 is a choice, so attempt 3 is the acceptance from that probe (`ask: 'stop'`, Down, Up, Circle, rerun). If a is 0 everywhere with the fix, those talks really are plain at progress 6.

### Attempt 2 results (`bde83b8`, tier2: 152 pass, 1 fail; the fail is the w3 diagnostic)
With the route fix, **three choices**:
| probe | o | t | **a** |
|---|---|---|---|
| field 335 model 8 (Kalm entry) | 1 (reached) | 22 | **1** (window 0) |
| mds7_w1 (148) model 2 | 2 (stuck, in talk range) | 87 | **3** (window 2) |
| mds7_w1 (148) model 3 | 1 (reached) | 88 | **3** (window 2) |

Everything else matched attempt 1 / the sixth budget (o, p, r, t identical; a 0): field 335 models 1, 2, 6, 7 and mds7_w2 models 3, 4 talk plainly at progress 6. The w3 diagnostic: map_cur 150, game_state 1, **loading 0**. The field is entered, but g_IsFieldLoading never reads 2, so the settle wait times out. Not pursued: the asks are elsewhere.

Reading:
- **The route fix was the missing piece.** The same probes, unchanged except for the look-before-press, now see choices where six budgets of talks saw none. So field 335 model 8's talk is a choice in window 0, and so are field 148 models 2 and 3's, in window 2.
- **Field 148 is the Beginner's Hall** (hypothesis, consistent with the owner: "above the weapon shop", every person asks Yes/No). Its askers are models 2 and 3 here. Models 4-8 stay out of reach from the boot point.

## Attempt 3 plan (the last in this budget; one push, 8 scenarios): the acceptance
`runner/test/unit/choice-accept-scenarios.js` (test `choice-accept.test.js`). The probe generator and probes are removed (definitions in `bde83b8`). Two candidates: **kalm-8** (window 0: the issue's `dialogPointer` 0x8008328E and `dialogPointerY` 0x8008329A, pinned by a Tier 1 check) and **hall-3** (window 2, a second witness). Each: route with `ask: 'stop'`, then
- `37a`: state 6, pointerEnabled 1 (ptr_on); reports y (pointerY);
- `37b`: mark, Down: y increased since the mark (down_ok), state 6; reports y;
- `37c`: mark, Down, Up: y unchanged since the mark (back_ok);
- `37d`: Circle: the window leaves state 6 (picked, left_wait).
All with field check and rerun match. The +16 is read from the reported y of 37a and 37b (the format has sign checks, not differences); if it holds, a confirmation pins exact values.

### Attempt 3 results (`d559bc5`, tier2: 139 pass, 0 fail): **the acceptance holds**
| scenario | kalm-8 (window 0) | hall-3 (window 2) |
|---|---|---|
| `37a` stop at the choice | o 1, a 1, waiting 1, **ptr_on 1**, **y 22**, match 1 | o 1, a 3, waiting 1, ptr_on 1, y 22, match 1 |
| `37b` Down | down_ok 1, waiting 1, **y 38**, match 1 | the same |
| `37c` Down, Up | back (sign 0, held), waiting 1, **y 22**, match 1 | the same |
| `37d` Circle | **picked 1**, left_wait 1, match 1 | the same |

- In state 6, `dialogPointer` (window 0's pointerEnabled, 0x8008328E) reads 1.
- `dialogPointerY` (0x8008329A) reads 22, which is line 1 × 16 + 6: the first option sits under a one-line question. Down raises it by 16 to 38, and Up returns it to 22.
- Circle closes the window: it leaves state 6 within one frame.
- Every scenario's rerun matches. Window 2 at the Beginner's Hall behaves identically.

## Outcome (seventh budget)
- `dialogPointer` and `dialogPointerY` are **confirmed** in `semantic/addresses.js` (synced; `addresses.json` re-exported). `dialogue()` with the shipped table now reports `choice: { row }`: row 1 at the opening, row 2 after Down.
- The confirmation run pins exact values: y 22 in 37a and 37c, 38 in 37b.
- **Route fix** (`runner/route.js`, `ROUTE_ASK_LOOK`): routed talks with `ask` now see choices. This was the cause of six budgets of "talks, no choice".
- Reusable boot points: the world entry into field 335 (`disc1-wm1-kalm`, 600 frames, Circle ×4, Up), and `disc1-mds7-w1` (field 148, the Beginner's Hall per the owner).
- Attempts: 3 of the seventh budget (1 probe, 2 probe with the fix, 3 acceptance), plus this confirmation run.
