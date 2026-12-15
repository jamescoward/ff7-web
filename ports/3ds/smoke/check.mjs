// Checks one emulator screenshot of the 3DS spike app (#358, ports/3ds/smoke.sh).
//
//   node check.mjs no-disc <screenshot.png> <console-font.bin>
//   node check.mjs pattern <screenshot.png> <console-font.bin> rgb565|xrgb8888
//   node check.mjs text <screenshot.png> <console-font.bin>      (prints the bottom screen)
//
// The screenshot is the emulator's default layout at native size: 400x480,
// top screen at (0,0) 400x240, bottom screen at (40,240) 320x240. The bottom
// screen is read as text by matching each 8x8 cell against libctru's console
// font (extracted from the pinned toolchain at run time, not committed). The
// top screen is compared pixel by pixel with the test pattern that
// host/main.c draws in its -DSPIKE_TEST_PATTERN build.
//
// Original project code, GPL-2.0-or-later. No dependencies beyond Node.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

export const SHOT_W = 400;
export const SHOT_H = 480;
export const TOP = { x: 0, y: 0, w: 400, h: 240 };
export const BOTTOM = { x: 40, y: 240, w: 320, h: 240 };
export const CONSOLE_COLS = 40;
export const CONSOLE_ROWS = 30;

// The emulator widens RGB565 to 8 bits per channel; renderers differ in the
// low bits (bit replication or scaling). A real fault moves a channel by far
// more: the closest two pattern colours differ by 123 in at least one channel.
export const CHANNEL_TOLERANCE = 6;

// Mirrors run_test_pattern() in host/main.c: values are RGB565 fields.
export const PATTERN = {
  w: 320,
  h: 240,
  barWidth: 40,
  bars: [
    [31, 0, 0], [0, 63, 0], [0, 0, 31], [31, 63, 31],
    [31, 63, 0], [0, 63, 31], [31, 0, 31], [16, 32, 16],
  ],
  marks: [
    { x0: 4, y0: 4, x1: 20, y1: 20, rgb: [0, 0, 0] },            // top-left, black
    { x0: 300, y0: 220, x1: 316, y1: 236, rgb: [31, 63, 31] },   // bottom-right, white
  ],
};

export const NO_DISC_LINES = [
  'FF7 3DS speed spike (#321)',
  '',
  'No disc image found.',
  '',
  'Put your own .cue/.bin, .chd or .pbp',
  'in sdmc:/ff7-3ds/',
  '',
  'Optional BIOS: sdmc:/ff7-3ds/system/',
  '',
  'START: quit',
];

export function patternLines(format) {
  return [
    'FF7 3DS speed spike (#321)',
    '',
    'Test pattern (#358)',
    `${format === 'xrgb8888' ? 'XRGB8888' : 'RGB565'} ${PATTERN.w} x ${PATTERN.h}`,
    '',
    'START: quit',
  ];
}

/** Decodes an 8-bit RGB or RGBA, non-interlaced PNG to { width, height, rgb }. */
export function decodePng(buf) {
  const sig = '89504e470d0a1a0a';
  if (buf.subarray(0, 8).toString('hex') !== sig) throw new Error('not a PNG');
  let pos = 8, width = 0, height = 0, channels = 0;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const depth = body[8], colour = body[9], interlace = body[12];
      if (depth !== 8 || (colour !== 2 && colour !== 6) || interlace !== 0) {
        throw new Error(`unsupported PNG (depth ${depth}, colour type ${colour}, interlace ${interlace})`);
      }
      channels = colour === 6 ? 4 : 3;
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  if (!width || !height) throw new Error('PNG has no IHDR');
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== (stride + 1) * height) throw new Error('PNG data has the wrong size');
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? out[dst + i - channels] : 0;
      const b = y > 0 ? out[dst + i - stride] : 0;
      const c = i >= channels && y > 0 ? out[dst + i - stride - channels] : 0;
      let pred;
      switch (filter) {
        case 0: pred = 0; break;
        case 1: pred = a; break;
        case 2: pred = b; break;
        case 3: pred = (a + b) >> 1; break;
        case 4: {
          const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          break;
        }
        default: throw new Error(`bad PNG filter ${filter}`);
      }
      out[dst + i] = (raw[src + i] + pred) & 0xff;
    }
  }
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) out.copy(rgb, i * 3, i * channels, i * channels + 3);
  return { width, height, rgb };
}

const widen5 = (v) => (v << 3) | (v >> 2);
const widen6 = (v) => (v << 2) | (v >> 4);

/** The top screen the pattern build must show: 400x240 RGB, black borders. */
export function expectedPattern() {
  const rgb = Buffer.alloc(TOP.w * TOP.h * 3);
  const x0 = (TOP.w - PATTERN.w) / 2, y0 = (TOP.h - PATTERN.h) / 2;
  for (let y = 0; y < PATTERN.h; y++) {
    for (let x = 0; x < PATTERN.w; x++) {
      let c = PATTERN.bars[Math.floor(x / PATTERN.barWidth)];
      for (const m of PATTERN.marks) if (x >= m.x0 && x < m.x1 && y >= m.y0 && y < m.y1) c = m.rgb;
      const o = ((y0 + y) * TOP.w + x0 + x) * 3;
      rgb[o] = widen5(c[0]);
      rgb[o + 1] = widen6(c[1]);
      rgb[o + 2] = widen5(c[2]);
    }
  }
  return { width: TOP.w, height: TOP.h, rgb };
}

export function crop(img, r) {
  if (r.x + r.w > img.width || r.y + r.h > img.height) throw new Error('crop outside the image');
  const rgb = Buffer.alloc(r.w * r.h * 3);
  for (let y = 0; y < r.h; y++) {
    img.rgb.copy(rgb, y * r.w * 3, ((r.y + y) * img.width + r.x) * 3, ((r.y + y) * img.width + r.x + r.w) * 3);
  }
  return { width: r.w, height: r.h, rgb };
}

function countMismatches(a, b, map) {
  let bad = 0, first = null;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const [sx, sy, order] = map(x, y);
      const o = (y * a.width + x) * 3, p = (sy * b.width + sx) * 3;
      for (let ch = 0; ch < 3; ch++) {
        if (Math.abs(a.rgb[o + ch] - b.rgb[p + order[ch]]) > CHANNEL_TOLERANCE) {
          bad++;
          first ??= { x, y, got: [...a.rgb.subarray(o, o + 3)], want: order.map((k) => b.rgb[p + k]) };
          break;
        }
      }
    }
  }
  return { bad, first };
}

/**
 * Compares a 400x240 top screen with the expected pattern, every pixel.
 * On failure, `hint` names a known fault when the picture matches one.
 */
export function checkPattern(top) {
  const want = expectedPattern();
  if (top.width !== want.width || top.height !== want.height) {
    return { ok: false, reason: `top screen is ${top.width}x${top.height}, expected ${want.width}x${want.height}` };
  }
  const W = want.width, H = want.height;
  const id = [0, 1, 2];
  const exact = countMismatches(top, want, (x, y) => [x, y, id]);
  if (exact.bad === 0) return { ok: true };
  const faults = {
    'red and blue are swapped': (x, y) => [x, y, [2, 1, 0]],
    'red and green are swapped': (x, y) => [x, y, [1, 0, 2]],
    'green and blue are swapped': (x, y) => [x, y, [0, 2, 1]],
    'the picture is upside down': (x, y) => [x, H - 1 - y, id],
    'the picture is mirrored left to right': (x, y) => [W - 1 - x, y, id],
    'the picture is rotated by 180 degrees': (x, y) => [W - 1 - x, H - 1 - y, id],
  };
  let hint = null;
  for (const [name, map] of Object.entries(faults)) {
    if (countMismatches(top, want, map).bad === 0) { hint = name; break; }
  }
  const f = exact.first;
  return {
    ok: false,
    hint,
    reason: `${exact.bad} of ${W * H} top-screen pixels differ from the test pattern` +
      (hint ? `: ${hint}` : '') +
      `; first at (${f.x},${f.y}): got rgb(${f.got}), expected rgb(${f.want})`,
  };
}

/**
 * Reads the 320x240 bottom screen as 30 lines of 40 characters. `font` is
 * libctru's default console font: 256 glyphs, 8 bytes each, top row first,
 * bit 7 the left pixel. A cell that matches no glyph reads as U+FFFD.
 */
export function readConsole(bottom, font) {
  if (font.length !== 2048) throw new Error(`console font is ${font.length} bytes, expected 2048`);
  if (bottom.width !== BOTTOM.w || bottom.height !== BOTTOM.h) throw new Error('bottom screen has the wrong size');
  const glyphs = new Map();
  for (let ch = 255; ch >= 0; ch--) {
    const key = font.subarray(ch * 8, ch * 8 + 8).toString('hex');
    // Printable ASCII wins over other code points with the same shape.
    if (!glyphs.has(key) || (ch >= 32 && ch < 127)) glyphs.set(key, ch);
  }
  const lines = [];
  for (let row = 0; row < CONSOLE_ROWS; row++) {
    let line = '';
    for (let col = 0; col < CONSOLE_COLS; col++) {
      const cell = Buffer.alloc(8);
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const o = ((row * 8 + y) * bottom.width + col * 8 + x) * 3;
          const lit = bottom.rgb[o] > 127 || bottom.rgb[o + 1] > 127 || bottom.rgb[o + 2] > 127;
          if (lit) cell[y] |= 0x80 >> x;
        }
      }
      const ch = glyphs.get(cell.toString('hex'));
      line += ch === undefined ? '�' : ch === 0 ? ' ' : String.fromCharCode(ch);
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** The whole console must equal `expected`: those lines, then blank rows. */
export function checkConsole(lines, expected) {
  for (let i = 0; i < CONSOLE_ROWS; i++) {
    const want = expected[i] ?? '', got = lines[i] ?? '';
    if (got !== want) {
      return { ok: false, reason: `bottom screen line ${i + 1} is ${JSON.stringify(got)}, expected ${JSON.stringify(want)}` };
    }
  }
  return { ok: true };
}

export function checkScreenshot(mode, png, font, format) {
  const img = decodePng(png);
  if (img.width !== SHOT_W || img.height !== SHOT_H) {
    return { ok: false, reason: `screenshot is ${img.width}x${img.height}, expected ${SHOT_W}x${SHOT_H}` };
  }
  const lines = readConsole(crop(img, BOTTOM), font);
  if (mode === 'no-disc') return checkConsole(lines, NO_DISC_LINES);
  if (mode === 'pattern') {
    if (format !== 'rgb565' && format !== 'xrgb8888') throw new Error('format must be rgb565 or xrgb8888');
    const text = checkConsole(lines, patternLines(format));
    if (!text.ok) return text;
    return checkPattern(crop(img, TOP));
  }
  throw new Error(`unknown mode ${mode}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [mode, shot, fontPath, format] = process.argv.slice(2);
  if (!mode || !shot || !fontPath) {
    console.error('usage: check.mjs no-disc|pattern|text <screenshot.png> <console-font.bin> [rgb565|xrgb8888]');
    process.exit(2);
  }
  if (mode === 'text') {   // print the bottom screen as text, for diagnosis
    const img = decodePng(readFileSync(shot));
    console.log(readConsole(crop(img, BOTTOM), readFileSync(fontPath)).join('\n').trimEnd());
    process.exit(0);
  }
  let result;
  try {
    result = checkScreenshot(mode, readFileSync(shot), readFileSync(fontPath), format);
  } catch (e) {
    result = { ok: false, reason: e.message };
  }
  console.log(result.ok ? 'ok' : result.reason);
  process.exit(result.ok ? 0 : 1);
}
