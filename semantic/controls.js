// What a touch means in each game state (#114, later #146): plain data and
// pure functions, platform-neutral (no DOM, Worker, Node or timers), so a
// native frontend can reuse them. Button names are the keys of PAD in
// runner/pad.js and web/js/pad.js.
//
// Sources: Circle closes a message window that is waiting (#108,
// notes/108-dialogue-state.md). A choice window's cursor and option range
// come from dialogue().choice (#168, #328); the choice panel (#177) plans to
// the tapped option with the menu planner and confirms with Circle.
// The field buttons are the ones #23 put on the touch layout (Circle talks
// and examines, Triangle opens the menu, Cross cancels); #146 moved them here.
// #25 adds the context-aware Interact label (interactLabel), over #112 nearby().
// Original project code, GPL-2.0-or-later.

/**
 * Field actions (#23, #146), in screen order: what each field button is
 * called and which pad button it holds. `kind` is 'action' for the main
 * buttons and 'back' for the smaller cancel button. The labels carry the
 * PlayStation symbol of the button they press.
 */
export const FIELD_ACTIONS = Object.freeze([
  Object.freeze({ id: 'interact', label: 'Interact ○', button: 'circle', kind: 'action' }),
  Object.freeze({ id: 'menu', label: 'Menu △', button: 'triangle', kind: 'action' }),
  Object.freeze({ id: 'back', label: 'Back ✕', button: 'cross', kind: 'back' }),
]);

/**
 * May drag-to-walk hold Cross to run (#403)? Cross runs in the field, but it
 * is cancel in the menus and in battle, where a long drag would back out of a
 * screen. false only for a confirmed menu or battle mode() sample; anything
 * else, a failed read included, leaves running as it is.
 */
export function dragMayRun(sample) {
  if (sample?.confirmed !== true) return true;
  const m = sample.value?.mode;
  return m !== 'menu' && m !== 'battle';
}

/** Dialogue actions: what a tap does, and in which dialogue() state. */
export const DIALOGUE_ACTIONS = Object.freeze({
  advance: Object.freeze({ id: 'advance', button: 'circle', when: 'waiting' }),
  choose: Object.freeze({ id: 'choose', button: 'circle', when: 'choice' }),
});

/**
 * Choice windows (#177). dialogue().choice is { row, first, last } (#168,
 * #328): `row` is the window line the pointer is on, and the options are the
 * lines first..last. Option i (0-based) is line first + i. The game moves the
 * pointer with Up and Down, stops at both ends (it does not wrap; #328, Tier 2
 * save-boot-38a/b-choice-range-*), and Circle picks the option.
 *
 * CHOICE_OPTIONS_MAX is a sanity bound on last - first + 1, not a game fact:
 * a larger range is treated as a misread. The labels are generic ("Choice 1",
 * ...): no game text is shown.
 */
export const DIALOGUE_CHOICE = Object.freeze({
  wraps: false,
  axis: 'vertical',
  optionsMax: 16,
  label: 'Choice',
});

/**
 * The open choice in a dialogue() sample, as options:
 * { options, option } (option: the pointer's 0-based option), or null when
 * the read is unconfirmed, failed, has no choice, has no range, or the
 * pointer is outside the range.
 */
export function dialogueChoice(sample) {
  if (sample?.confirmed !== true) return null;
  const c = sample.value?.choice;
  if (!c) return null;
  const { row, first, last } = c;
  if (![row, first, last].every(Number.isInteger)) return null;
  if (first < 0 || last < first || last - first + 1 > DIALOGUE_CHOICE.optionsMax) return null;
  if (row < first || row > last) return null;
  return { options: last - first + 1, option: row - first };
}

/** The choice panel's rows for a sample: [{ option, label }], [] when no choice is open. */
export function dialogueChoiceRows(sample) {
  const c = dialogueChoice(sample);
  if (!c) return [];
  return Array.from({ length: c.options }, (_, i) => ({ option: i, label: `${DIALOGUE_CHOICE.label} ${i + 1}` }));
}

/**
 * The menu planner's arguments (semantic/planner.js planCursorMove) to move
 * the choice pointer to option `option`: { from, to, rows, wraps, axis }, in
 * option numbers. The executor's cursor is dialogueChoice(sample).option.
 * null when no choice is open or `option` is out of range.
 */
export function dialogueChoiceMove(sample, option) {
  const c = dialogueChoice(sample);
  if (!c || !Number.isInteger(option) || option < 0 || option >= c.options) return null;
  return { from: c.option, to: option, rows: c.options, wraps: DIALOGUE_CHOICE.wraps, axis: DIALOGUE_CHOICE.axis };
}

/**
 * The pad button a tap should press for a dialogue() sample, or null.
 * Only a confirmed read of a window that is waiting for Circle gives one:
 * typing, closed, unconfirmed and failed reads give null.
 */
export function dialogueTapButton(sample) {
  if (sample?.value?.waiting === true && sample.confirmed === true) return DIALOGUE_ACTIONS.advance.button;
  return null;
}

/**
 * Main-menu panel actions (#115): what a tap on the touch panel presses.
 * A row tap moves the cursor there with the menu planner, then presses
 * `select`; Back and Close both press Cross, the menus' cancel button: it
 * closes the main menu (Tier 2: reactor-mode-3-menu-close) and backs out of a
 * sub-screen (the Item screen: save-boot-14d, 14e). They pressed Triangle until
 * #403, which did nothing in the menu on the owner's iPhone.
 * Rows the game greys out (PHS, Save) are not special-cased: the input is
 * still sent and the game ignores it, as it would a pad press.
 */
export const MENU_PANEL_ACTIONS = Object.freeze({
  select: Object.freeze({ id: 'select', button: 'circle' }),
  back: Object.freeze({ id: 'back', label: 'Back', button: 'cross' }),
  close: Object.freeze({ id: 'close', label: 'Close', button: 'cross' }),
});

/**
 * Battle command panel actions (#116). A command-row tap moves the command
 * cursor there with the menu planner, then presses `select`. In target
 * selection, Prev and Next move the target cursor (Left, Right), Confirm
 * takes it (Circle) and Back cancels it (Cross).
 *
 * Back is Cross, not Triangle as the #116 contract says: in the reference
 * decomp (Xeeynamo/ff7-decomp@2c9239a, src/battle/battle3.c) the targeting
 * code cancels on PAD_CROSS ("pressed Cancel/Back"), and PAD_TRIANGLE in
 * battle closes the command menu altogether (it sets the widget to -1, the
 * switch to the next ready character). Tier 2 (#403,
 * save-boot-50a-battle-cross-back) checks Cross from target selection and,
 * for `listBack`, from the Magic and Item lists.
 */
export const BATTLE_PANEL_ACTIONS = Object.freeze({
  select: Object.freeze({ id: 'select', button: 'circle' }),
  prev: Object.freeze({ id: 'prev', label: '◀ Prev', button: 'left', when: 'targeting' }),
  next: Object.freeze({ id: 'next', label: 'Next ▶', button: 'right', when: 'targeting' }),
  confirm: Object.freeze({ id: 'confirm', label: 'Confirm ○', button: 'circle', when: 'targeting' }),
  back: Object.freeze({ id: 'back', label: 'Back ✕', button: 'cross', when: 'targeting' }),
  listBack: Object.freeze({ id: 'listBack', label: 'Back ✕', button: 'cross', when: 'list' }),
});

/** The targeting buttons, in screen order. */
export const BATTLE_TARGET_ACTIONS = Object.freeze(['prev', 'next', 'confirm', 'back']);

/**
 * Native Item screen actions (#135, Labs flag `native-item`). An item tap
 * moves the list cursor there with the menu planner, then presses `select`;
 * a party tap does the same with the party cursor. Back presses Cross, the
 * menus' cancel button (as the field Back, FIELD_ACTIONS). On the list,
 * Cross goes to the Item screen's tab row (itemMenuScreen 0, save-boot-14d),
 * and a second Cross returns to the main menu (menuOverlay 0, 14e). On the
 * target page it returns to the list (a source claim).
 */
export const ITEM_SCREEN_ACTIONS = Object.freeze({
  select: Object.freeze({ id: 'select', button: 'circle' }),
  back: Object.freeze({ id: 'back', label: 'Back ✕', button: 'cross' }),
});

/**
 * Native Save screen actions (#257 part 2, Labs flag `native-save`).
 * `select` (Circle) chooses the card on the card page (saveScreenState 0 to
 * 2, save-boot-33b), opens the Yes/No prompt on the file page (1 to 7) and
 * takes Yes there (7 to 4, save-boot-32a). Back presses Cross, the menus'
 * cancel button; where it goes from each page is a source claim only
 * (SAVEMENU_HandleSave), not measured.
 */
export const SAVE_SCREEN_ACTIONS = Object.freeze({
  select: Object.freeze({ id: 'select', label: 'Use card 1', button: 'circle' }),
  back: Object.freeze({ id: 'back', label: 'Back ✕', button: 'cross' }),
});

/**
 * Native Equip screen actions (#121, Labs flag `native-equip`). A tap on
 * the first spare weapon presses `select` twice (the Weapon slot, then the
 * list's first entry; save-boot-15c, semantic/equip-screen.js). Back
 * presses Cross, the menus' cancel button; where it goes from the Equip
 * screen is not measured.
 */
export const EQUIP_SCREEN_ACTIONS = Object.freeze({
  select: Object.freeze({ id: 'select', button: 'circle' }),
  back: Object.freeze({ id: 'back', label: 'Back ✕', button: 'cross' }),
});

/**
 * Native Materia screen actions (#250, Labs flag `native-materia`). A tap
 * runs the slot column plan, presses `select` (the list opens), runs the
 * list plan, then presses `select` (the materia goes into the slot;
 * save-boot-27a, semantic/materia-screen.js). Back presses Cross.
 */
export const MATERIA_SCREEN_ACTIONS = Object.freeze({
  select: Object.freeze({ id: 'select', button: 'circle' }),
  back: Object.freeze({ id: 'back', label: 'Back ✕', button: 'cross' }),
});

/**
 * Context-aware Interact labels (#25, Labs flag `interact-label`). The
 * Interact button still presses Circle; only its label changes, from a
 * nearby() result (semantic/layer.js, #112).
 */
export const INTERACT_LABELS = Object.freeze({
  talk: Object.freeze({ id: 'talk', label: 'Talk ○' }),
  exit: Object.freeze({ id: 'exit', label: 'Exit ○' }),
});

/**
 * What the Interact button should say for a nearby() result:
 * { id, label, dim }. id is 'talk', 'exit' or 'interact' (the plain label,
 * FIELD_ACTIONS). Pure: no DOM.
 *
 * - A failed read, a result with a reason (not in a settled field) or an
 *   unconfirmed result says nothing either way: the plain label, not dimmed.
 *   #237 confirmed fieldZ, fieldTalkOff and fieldTalkRange at one talk
 *   (notes/237-talk-rule.md), so nearby() is confirmed in a settled field
 *   whose other reads are confirmed. Facing is still the reference's rule.
 * - Confirmed, an NPC in range: Talk. Circle talks to an NPC in range, so
 *   Talk wins over an exit in range (agent default, #25).
 * - Confirmed, an exit in range and no NPC: Exit.
 * - Confirmed, nothing in range: the plain label, dimmed (agent default,
 *   #25: dimmed, not hidden, so the layout never shifts).
 */
export function interactLabel(sample) {
  const plain = FIELD_ACTIONS.find((a) => a.id === 'interact');
  const list = sample?.value;
  if (!Array.isArray(list) || sample.reason || sample.confirmed !== true) {
    return { id: plain.id, label: plain.label, dim: false };
  }
  const inRange = (kind) => list.some((e) => e?.kind === kind && e.inRange === true);
  if (inRange('npc')) return { ...INTERACT_LABELS.talk, dim: false };
  if (inRange('exit')) return { ...INTERACT_LABELS.exit, dim: false };
  return { id: plain.id, label: plain.label, dim: true };
}

/**
 * Naming screen actions (#289). Cloud's name entry runs as gameState menu
 * (5) with fieldEventCmd 6 (semantic/layer.js naming()). "Use default name"
 * presses Start, then Circle: Start moves the screen's cursor to its
 * confirm item, Circle takes it. #120 budget 4 measured it in md1_1's gate
 * scene (PR #197, `touch-s2s-gw-sc`): the screen closed 179 frames after it
 * opened. Circle alone never closed it. Each group is held `hold` frames,
 * one group every `every` frames, in turn, until the screen closes or
 * `timeout` frames pass. That `timeout` is an agent default, about ten
 * times the measured 179.
 */
export const NAMING_ACTIONS = Object.freeze({
  useDefault: Object.freeze({
    id: 'use-default',
    label: 'Use default name',
    sequence: Object.freeze([Object.freeze(['start']), Object.freeze(['circle'])]),
    hold: 4,
    every: 30,
    timeout: 1800,
  }),
});

/**
 * Which press group the "Use default name" plan holds at frame `f` (0 at
 * the first press) of a run, or null between presses. Groups cycle in order:
 * group (f / every) mod n is held for frames [k * every, k * every + hold).
 * Pure; the route step (runner/route.js) and the touch layer both follow it.
 */
export function namingPressAt(f, action = NAMING_ACTIONS.useDefault) {
  if (!(Number.isInteger(f) && f >= 0)) throw new RangeError(`frame ${f}`);
  if (f % action.every >= action.hold) return null;
  return action.sequence[Math.floor(f / action.every) % action.sequence.length];
}
