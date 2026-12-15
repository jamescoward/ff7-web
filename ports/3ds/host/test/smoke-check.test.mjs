// Tier 1 tests for the emulator smoke run's checker and fault planter (#358).
// Synthetic images only: no emulator, no toolchain, no game data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import {
  BOTTOM, NO_DISC_LINES, SHOT_H, SHOT_W, TOP,
  checkConsole, checkPattern, checkScreenshot, crop, decodePng, expectedPattern, patternLines, readConsole,
} from '../../smoke/check.mjs';
import { FAULTS, plant } from '../../smoke/plant.mjs';

// A stand-in console font: glyph n is the byte n in each of its 8 rows XOR the
// row number, so every glyph is distinct. (The real font is not in the repo.)
function fakeFont() {
  const font = Buffer.alloc(2048);
  for (let ch = 1; ch < 256; ch++) for (let y = 0; y < 8; y++) font[ch * 8 + y] = ch ^ (y * 37 & 0xff);
  font.fill(0, 32 * 8, 33 * 8);   // space is blank, as in the real font
  return font;
}

function drawText(img, font, lines) {
  lines.forEach((line, row) => {
    [...line].forEach((c, col) => {
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          if (!(font[c.charCodeAt(0) * 8 + y] & (0x80 >> x))) continue;
          const o = ((BOTTOM.y + row * 8 + y) * img.width + BOTTOM.x + col * 8 + x) * 3;
          img.rgb.fill(255, o, o + 3);
        }
      }
    });
  });
}

function screenshot(lines, top) {
  const img = { width: SHOT_W, height: SHOT_H, rgb: Buffer.alloc(SHOT_W * SHOT_H * 3) };
  if (top) for (let y = 0; y < TOP.h; y++) top.rgb.copy(img.rgb, y * SHOT_W * 3, y * TOP.w * 3, (y + 1) * TOP.w * 3);
  drawText(img, fakeFont(), lines);
  return img;
}

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function encodePng(img, alpha = false) {
  const ch = alpha ? 4 : 3;
  const raw = Buffer.alloc((img.width * ch + 1) * img.height);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const o = y * (img.width * ch + 1) + 1 + x * ch;
      img.rgb.copy(raw, o, (y * img.width + x) * 3, (y * img.width + x) * 3 + 3);
      if (alpha) raw[o + 3] = 255;
    }
  }
  const chunk = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
    return Buffer.concat([head, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.width, 0);
  ihdr.writeUInt32BE(img.height, 4);
  ihdr[8] = 8;
  ihdr[9] = alpha ? 6 : 2;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function transformed(img, map) {
  const out = { width: img.width, height: img.height, rgb: Buffer.alloc(img.rgb.length) };
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const [sx, sy, order] = map(x, y);
      for (let c = 0; c < 3; c++) out.rgb[(y * img.width + x) * 3 + c] = img.rgb[(sy * img.width + sx) * 3 + order[c]];
    }
  }
  return out;
}

test('the expected pattern has the bars, marks and borders main.c draws', () => {
  const p = expectedPattern();
  const at = (x, y) => [...p.rgb.subarray((y * p.width + x) * 3, (y * p.width + x) * 3 + 3)];
  assert.deepEqual(at(0, 100), [0, 0, 0]);            // left border
  assert.deepEqual(at(399, 100), [0, 0, 0]);          // right border
  assert.deepEqual(at(40, 0), [255, 0, 0]);           // red bar starts at x 40
  assert.deepEqual(at(80, 100), [0, 255, 0]);
  assert.deepEqual(at(120, 100), [0, 0, 255]);
  assert.deepEqual(at(160, 100), [255, 255, 255]);
  assert.deepEqual(at(200, 100), [255, 255, 0]);
  assert.deepEqual(at(240, 100), [0, 255, 255]);
  assert.deepEqual(at(280, 100), [255, 0, 255]);
  assert.deepEqual(at(320, 100), [132, 130, 132]);    // 0x8410
  assert.deepEqual(at(44, 4), [0, 0, 0]);             // top-left mark
  assert.deepEqual(at(59, 19), [0, 0, 0]);
  assert.deepEqual(at(60, 20), [255, 0, 0]);
  assert.deepEqual(at(340, 220), [255, 255, 255]);    // bottom-right mark
  assert.deepEqual(at(356, 236), [132, 130, 132]);
});

test('checkPattern accepts the pattern, and a few levels of widening difference', () => {
  assert.deepEqual(checkPattern(expectedPattern()), { ok: true });
  const near = expectedPattern();
  for (let i = 0; i < near.rgb.length; i++) near.rgb[i] = near.rgb[i] === 255 ? 249 : near.rgb[i] === 0 ? 6 : near.rgb[i];
  assert.equal(checkPattern(near).ok, true);
});

test('checkPattern rejects channel swaps, flips, one wrong pixel and a wrong size, and names known faults', () => {
  const id = [0, 1, 2], W = TOP.w, H = TOP.h;
  const cases = [
    ['red and blue are swapped', (x, y) => [x, y, [2, 1, 0]]],
    ['red and green are swapped', (x, y) => [x, y, [1, 0, 2]]],
    ['green and blue are swapped', (x, y) => [x, y, [0, 2, 1]]],
    ['the picture is upside down', (x, y) => [x, H - 1 - y, id]],
    ['the picture is mirrored left to right', (x, y) => [W - 1 - x, y, id]],
    ['the picture is rotated by 180 degrees', (x, y) => [W - 1 - x, H - 1 - y, id]],
  ];
  for (const [hint, map] of cases) {
    const r = checkPattern(transformed(expectedPattern(), map));
    assert.equal(r.ok, false, hint);
    assert.equal(r.hint, hint);
  }
  const onePixel = expectedPattern();
  onePixel.rgb[(100 * W + 100) * 3] ^= 0x80;
  const r = checkPattern(onePixel);
  assert.equal(r.ok, false);
  assert.match(r.reason, /^1 of 96000 /);
  assert.equal(checkPattern({ width: W, height: H, rgb: Buffer.alloc(W * H * 3) }).ok, false);   // blank screen
  const shifted = transformed(expectedPattern(), (x, y) => [Math.max(0, x - 1), y, id]);          // one pixel right
  assert.equal(checkPattern(shifted).ok, false);
  assert.equal(checkPattern({ width: 240, height: 400, rgb: Buffer.alloc(240 * 400 * 3) }).ok, false);
});

test('readConsole turns glyph cells back into text; unknown cells read as U+FFFD', () => {
  const img = screenshot(NO_DISC_LINES);
  const lines = readConsole(crop(img, BOTTOM), fakeFont());
  assert.deepEqual(lines.slice(0, NO_DISC_LINES.length), NO_DISC_LINES);
  assert.equal(lines.length, 30);
  assert.deepEqual(checkConsole(lines, NO_DISC_LINES), { ok: true });
  img.rgb.fill(255, (BOTTOM.y * SHOT_W + BOTTOM.x) * 3, (BOTTOM.y * SHOT_W + BOTTOM.x) * 3 + 3);   // damage the first cell
  assert.equal(readConsole(crop(img, BOTTOM), fakeFont())[0][0], '�');
  assert.throws(() => readConsole(crop(img, BOTTOM), Buffer.alloc(100)), /2048/);
});

test('checkConsole needs every line to match, including the blank rows after the text', () => {
  assert.equal(checkConsole(['FF7 3DS speed spike (#321)'], NO_DISC_LINES).ok, false);
  assert.equal(checkConsole([...NO_DISC_LINES, 'extra'], NO_DISC_LINES).ok, false);
  const wrong = [...NO_DISC_LINES];
  wrong[2] = 'No disc image found';
  assert.match(checkConsole(wrong, NO_DISC_LINES).reason, /line 3/);
});

test('checkScreenshot: PNG in, verdict out, for both modes and both PNG colour types', () => {
  const font = fakeFont();
  assert.deepEqual(checkScreenshot('no-disc', encodePng(screenshot(NO_DISC_LINES)), font), { ok: true });
  assert.deepEqual(checkScreenshot('no-disc', encodePng(screenshot(NO_DISC_LINES), true), font), { ok: true });
  assert.equal(checkScreenshot('no-disc', encodePng(screenshot([])), font).ok, false);
  for (const format of ['rgb565', 'xrgb8888']) {
    const good = encodePng(screenshot(patternLines(format), expectedPattern()));
    assert.deepEqual(checkScreenshot('pattern', good, font, format), { ok: true });
    const other = format === 'rgb565' ? 'xrgb8888' : 'rgb565';
    assert.equal(checkScreenshot('pattern', good, font, other).ok, false);   // the wrong format ran
    const swapped = transformed(expectedPattern(), (x, y) => [x, y, [2, 1, 0]]);
    const bad = checkScreenshot('pattern', encodePng(screenshot(patternLines(format), swapped)), font, format);
    assert.equal(bad.ok, false);
    assert.match(bad.reason, /red and blue are swapped/);
    assert.equal(checkScreenshot('pattern', encodePng(screenshot(patternLines(format))), font, format).ok, false);   // black top screen
  }
  const small = { width: 320, height: 240, rgb: Buffer.alloc(320 * 240 * 3) };
  assert.match(checkScreenshot('no-disc', encodePng(small), font).reason, /320x240/);
  assert.throws(() => decodePng(Buffer.from('not a png at all')), /not a PNG/);
});

test('every planted fault still applies to host/main.c and changes it', () => {
  const source = readFileSync(new URL('../main.c', import.meta.url), 'utf8');
  for (const fault of Object.keys(FAULTS)) {
    const out = plant(source, fault);
    assert.notEqual(out, source, fault);
  }
  assert.throws(() => plant(source, 'no-such-fault'), /unknown fault/);
  assert.throws(() => plant('int main(void) { return 0; }', 'swap-rb'), /expected one occurrence/);
});

test('the checker and main.c agree on the text they print', () => {
  const source = readFileSync(new URL('../main.c', import.meta.url), 'utf8');
  for (const piece of ['No disc image found.', 'Put your own .cue/.bin, .chd or .pbp', 'Optional BIOS: %s/', 'START: quit',
    'Test pattern (#358)', 'FF7 3DS speed spike (#321)']) {
    assert.ok(source.includes(piece), piece);
  }
});
