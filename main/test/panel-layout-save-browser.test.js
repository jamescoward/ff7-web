// Tier 1 (Chromium + WebKit, iPhone 14 Pro portrait and landscape): the native
// Save panel's layout under the Labs flag `menu-theme` (#288 part 2, Save
// slice). The backend is stubbed and the panel reads a fake source and a
// synthetic memory card (header and directory frames only), so this runs
// without the Wasm core or any game data.
//
// Flag off: the parts stack in DOM order (header, files, question, Use card
// 1/Back/Hide), as before. Flag on, in both orientations: the header across
// the top, the 15 files one to a line in file order (the game's Save screen
// lists its files one to a line), in a list that scrolls inside itself, the
// overwrite question below the list (at least two files show before it
// opens, at least one while it asks), and Use card 1, Back and Hide side by
// side across the bottom, inside the panel's bottom edge however far the
// list is scrolled (the panel itself does not scroll); file labels
// left-aligned; every target >= 44 px, inside the panel, nothing overlapping
// where it shows, no horizontal scroll, the panel still covers the picture,
// and nothing sits under the top bar where it overlaps the picture
// (landscape). With safe-layout on too.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { MENU_THEME_FLAG } from '../js/menu-theme.js';
import { BROWSERS, launch, loadPlaywright, serveWeb, until } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const STUB = 'export async function createWorkerBackend() { return { loaded: false, onFrameEnd() {}, setPad() {} }; }';
const FILES = 15;

async function openSavePanel(browser, flags, device) {
  const context = await browser.newContext({ ...pw.devices[device] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.goto(`${server.url}?labs=${flags}`);
  await page.evaluate(() => window.ff7web.ready);
  // An open Save screen on the file list, cursor on file 1, files 1 and 2
  // used: a synthetic card ("MC" header, directory frames, two save file
  // names in the first blocks, as the game names them) and the game's mask.
  await page.evaluate(() => {
    const card = new Uint8Array(128 * 1024);
    card[0] = 0x4d; card[1] = 0x43;
    for (let b = 1; b <= 15; b++) card[b * 128] = 0xa0;
    for (const n of [1, 2]) {
      const name = `BASCUS-94163FF7-S${String(n).padStart(2, '0')}`;
      const at = n * 128;
      card[at] = 0x51;
      for (let i = 0; i < name.length; i++) card[at + 0x0a + i] = name.charCodeAt(i);
    }
    let frame = 1000;
    setInterval(() => { frame++; }, 1000 / 60);
    const screen = window.ff7web.saveScreen;
    screen.setSource({
      get frame() { return frame; },
      saveScreen: async () => ({
        value: { page: 'file', state: 1, cardRow: null, fileRow: 0, fileOffset: 0, scrolling: 0, confirmRow: null, mask: 0b11 },
        confirmed: true,
      }),
      getCard: async () => card.slice(),
    });
    screen.setGate({ active: true });
  });
  await until(() => page.locator('#native-save').isVisible(), { timeout: 3000, what: 'Save panel shown' });
  await until(() => page.evaluate(() => /used/.test(document.querySelector('#native-save .ns-file[data-file="1"]')?.textContent ?? '')
    && !document.querySelector('#native-save .ns-file[data-file="1"]').disabled), { timeout: 3000, what: 'card read, file 2 offered' });
  return { context, page, errors };
}

// A used file asks before it is overwritten: show the question too.
async function ask(page) {
  await page.locator('#native-save .ns-file[data-file="1"]').tap();
  await until(() => page.locator('#native-save .ns-ask').isVisible(), { timeout: 2000, what: 'overwrite question' });
}

const saveBoxes = (page) => page.evaluate(() => {
  const root = document.getElementById('native-save');
  const rect = (el) => el.getBoundingClientRect().toJSON();
  const part = (cls) => rect(root.querySelector(cls));
  const label = (b) => b.textContent.trim() || b.className;
  const textBox = (b) => {
    const r = document.createRange();
    r.selectNodeContents(b);
    return { ...rect(b), label: label(b), textX: r.getBoundingClientRect().x, pad: parseFloat(getComputedStyle(b).paddingLeft) };
  };
  const files = root.querySelector('.ns-files');
  return {
    display: getComputedStyle(root).display,
    panel: rect(root),
    panelScrolls: root.scrollHeight > root.clientHeight + 0.5,
    picture: rect(document.getElementById('screen')),
    head: part('.ns-head'),
    files: rect(files),
    filesScroll: { top: files.scrollTop, height: files.scrollHeight, client: files.clientHeight },
    ask: part('.ns-ask'),
    nav: part('.ns-nav'),
    fileButtons: [...root.querySelectorAll('.ns-file')].map((b) => ({ ...textBox(b), file: Number(b.dataset.file) })),
    navButtons: [...root.querySelectorAll('.ns-nav .btn')].map((b) => ({ ...rect(b), label: label(b) })),
    bar: rect(document.querySelector('header.bar')),
    buttons: [...root.querySelectorAll('.btn')].map((b) => ({ ...rect(b), label: label(b), file: b.classList.contains('ns-file') })),
    innerW: window.innerWidth,
    scrollW: document.documentElement.scrollWidth,
  };
});

const overlaps = (a, b) => a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.height - 0.01 && b.y < a.y + a.height - 0.01;
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
const bottom = (r) => r.y + r.height;
const right = (r) => r.x + r.width;
// A file row the list shows (wholly inside the list's scrolled viewport).
const shown = (r, list) => r.y >= list.y - 0.5 && bottom(r) <= bottom(list) + 0.5;

for (const name of BROWSERS) {
  describe(`Save panel layout: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    for (const device of ['iPhone 14 Pro', 'iPhone 14 Pro landscape']) {
      test(`flag off (${device}): the parts stack in DOM order, as before`, async (t) => {
        if (skip) return t.skip(skip);
        const { context, page, errors } = await openSavePanel(browser, 'native-save', device);
        try {
          await ask(page);
          const m = await saveBoxes(page);
          assert.equal(m.display, 'flex');
          const order = [m.head, m.files, m.ask, m.nav];
          for (let i = 1; i < order.length; i++) assert.ok(order[i].y >= bottom(order[i - 1]) - 0.5, `part ${i} below part ${i - 1}`);
          // Files three to a line, as before.
          const [f0, f1, f2, f3] = m.fileButtons;
          assert.ok(near(f0.y, f1.y) && near(f1.y, f2.y) && f3.y > f0.y, 'files three to a line');
          assert.deepEqual(errors, []);
        } finally { await context.close(); }
      });

      for (const flags of [`native-save,${MENU_THEME_FLAG}`, `native-save,${MENU_THEME_FLAG},safe-layout`]) {
        test(`flag on (${device}, ${flags}): header on top, files one to a line in a scrolling list, question and Use card/Back/Hide below`, async (t) => {
          if (skip) return t.skip(skip);
          const { context, page, errors } = await openSavePanel(browser, flags, device);
          try {
            // Before the question opens, at least two files show at once.
            const pre = await saveBoxes(page);
            const preRows = pre.fileButtons.filter((f) => shown(f, pre.files)).length;
            assert.ok(preRows >= 2, `${preRows} file rows show at once before the question`);
            await ask(page);
            const m = await saveBoxes(page);
            assert.equal(m.display, 'grid');
            // Still covers the picture, as without the theme.
            for (const k of ['x', 'y', 'width', 'height']) assert.ok(near(m.panel[k], m.picture[k]), `panel ${k} ${m.panel[k]} vs picture ${m.picture[k]}`);
            // Header, files, question, nav from top to bottom.
            assert.ok(bottom(m.head) <= m.files.y + 0.5, 'header above the files');
            assert.ok(m.ask.y >= bottom(m.files) - 0.5, 'question below the files');
            assert.ok(m.nav.y >= bottom(m.ask) - 0.5, 'Use card/Back/Hide below the question');
            // Files one to a line, in file order, as wide as the list, labels left-aligned.
            const files = [...m.fileButtons].sort((a, b) => a.file - b.file);
            assert.equal(files.length, FILES);
            for (let i = 0; i < files.length; i++) {
              assert.ok(near(files[i].x, files[0].x) && near(files[i].width, files[0].width), `file ${i + 1} in the list column`);
              if (i > 0) assert.ok(files[i].y >= bottom(files[i - 1]) - 0.5, `file ${i + 1} below file ${i}`);
              assert.ok(near(files[i].textX, files[i].x + files[i].pad, 2), `${files[i].label} left-aligned (${files[i].textX} vs ${files[i].x + files[i].pad})`);
            }
            assert.ok(files[0].width > m.files.width * 0.9, 'a file row spans the list');
            // The list scrolls inside itself; the panel does not, and its nav row stays inside its bottom edge.
            assert.ok(m.filesScroll.height > m.filesScroll.client + 0.5, 'the file list scrolls');
            assert.equal(m.panelScrolls, false, 'the panel itself does not scroll');
            assert.ok(bottom(m.nav) <= bottom(m.panel) + 0.5, `nav bottom ${bottom(m.nav)} inside the panel (${bottom(m.panel)})`);
            const shownRows = files.filter((f) => shown(f, m.files));
            assert.ok(shownRows.length >= 1, `${shownRows.length} file rows show while the question asks`);
            assert.ok(shown(files[0], m.files), 'file 1 shows first');
            // Use card 1, Back and Hide side by side across the bottom.
            assert.equal(m.navButtons.length, 3);
            for (let i = 1; i < 3; i++) assert.ok(near(m.navButtons[i].y, m.navButtons[0].y) && m.navButtons[i].x >= right(m.navButtons[i - 1]) - 0.5, `nav button ${i} beside ${i - 1}`);
            assert.ok(m.nav.width > m.panel.width * 0.8, 'Use card/Back/Hide span the panel');
            // Nothing in the panel sits under the top bar (it overlaps the picture in landscape).
            if (overlaps(m.bar, m.panel)) for (const p of [m.head, m.files]) assert.ok(p.y >= bottom(m.bar) - 0.5, `part at ${p.y} under the top bar (bottom ${bottom(m.bar)})`);
            // Targets, bounds, overlaps (file rows only where the list shows them).
            for (const b of m.buttons) {
              assert.ok(b.width >= 44 && b.height >= 44, `${b.label} ${b.width}x${b.height} under 44 px`);
              assert.ok(b.x >= m.panel.x - 0.5 && right(b) <= right(m.panel) + 0.5, `${b.label} inside the panel`);
            }
            const live = m.buttons.filter((b) => !b.file || shown(b, m.files));
            for (let i = 0; i < live.length; i++) {
              for (let j = i + 1; j < live.length; j++) assert.ok(!overlaps(live[i], live[j]), `${live[i].label} overlaps ${live[j].label}`);
            }
            assert.ok(m.scrollW <= m.innerW, 'no horizontal scroll');

            // Scrolled to the end, file 15 shows above the question and nav, which have not moved.
            await page.evaluate(() => { const l = document.querySelector('#native-save .ns-files'); l.scrollTop = l.scrollHeight; });
            const e = await saveBoxes(page);
            const last = e.fileButtons.find((f) => f.file === FILES - 1);
            assert.ok(shown(last, e.files), `file ${FILES} shows at the end of the list`);
            assert.ok(near(e.nav.y, m.nav.y) && near(e.ask.y, m.ask.y), 'question and nav stay put while the list scrolls');
            assert.ok(bottom(e.nav) <= bottom(e.panel) + 0.5, 'nav still inside the panel');
            assert.deepEqual(errors, []);
          } finally { await context.close(); }
        });
      }
    }
  });
}
