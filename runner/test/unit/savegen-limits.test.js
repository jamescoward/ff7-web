// Save descriptions with limit level and learned limits (#384). Tier 1: the
// baseline savemap is a synthetic pattern, never game data. Offsets are
// written out by hand from the issue (record + 0x0E level, + 0x22 learned,
// records of 0x84 bytes from savemap 0x0054), independent of
// runner/savegen/layout.js.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { buildSavemap, descriptionProblems } from '../../savegen/index.js';
import { SAVEMAP_SIZE } from '../../savegen/layout.js';

const pattern = (seed) => {
  const b = new Uint8Array(SAVEMAP_SIZE);
  for (let i = 0; i < b.length; i++) b[i] = (i * 151 + seed) & 0xff;
  return b;
};

const base = {
  format: 1,
  label: 'Limits 1',
  slot: 1,
  field: { id: 116, x: 0, y: 0, triangle: 12, direction: 0 },
  party: [0, 1, 2],
  progress: 6,
  limits: [
    { record: 0, level: 2, learned: 0x0005 },
    { record: 8, level: 4, learned: 0xa21b },
  ],
};

const expected = (l) => {
  const at = 0x54 + 0x84 * l.record;
  return [
    [at + 0x0e, [l.level]],
    [at + 0x22, [l.learned & 0xff, l.learned >> 8]],
  ];
};

describe('limit level and learned limits (#384)', () => {
  const baseline = pattern(0x5a);
  const { savemap } = buildSavemap(baseline, base);
  const { limits: _omit, ...withoutLimits } = base;
  const plain = buildSavemap(baseline, withoutLimits).savemap;
  const writes = base.limits.flatMap(expected);

  test('each value lands at its record offset, little endian', () => {
    for (const [off, bytes] of writes) {
      assert.deepEqual([...savemap.subarray(off, off + bytes.length)], bytes, `0x${off.toString(16)}`);
    }
  });

  test('every other byte equals the same description without limits (except the checksum)', () => {
    const touched = new Set([0, 1, 2, 3]);
    for (const [off, bytes] of writes) bytes.forEach((_, i) => touched.add(off + i));
    for (let i = 0; i < SAVEMAP_SIZE; i++) {
      if (!touched.has(i)) assert.equal(savemap[i], plain[i], `0x${i.toString(16)}`);
    }
  });

  test('the checksum changes with the written values', () => {
    assert.notDeepEqual([...savemap.subarray(0, 2)], [...plain.subarray(0, 2)]);
  });

  test('the field is optional', () => {
    assert.deepEqual(descriptionProblems(withoutLimits), []);
  });

  test('limits combine with characters and equipment for the same record', () => {
    const d = structuredClone(base);
    d.characters = [{ record: 0, hp: 10, maxHp: 10, mp: 10, maxMp: 10, limit: 255 }];
    d.equipment = [{ record: 0, weapon: 0, armor: 0, accessory: 255 }];
    assert.deepEqual(descriptionProblems(d), []);
    const s = buildSavemap(baseline, d).savemap;
    const at = 0x54;
    assert.equal(s[at + 0x0e], 2);
    assert.equal(s[at + 0x0f], 255);
    assert.deepEqual([...s.subarray(at + 0x22, at + 0x24)], [0x05, 0x00]);
  });

  const bad = {
    'level 0': (d) => { d.limits[0].level = 0; },
    'level 5': (d) => { d.limits[0].level = 5; },
    'level 1.5': (d) => { d.limits[0].level = 1.5; },
    'learned 65536': (d) => { d.limits[0].learned = 0x10000; },
    'learned -1': (d) => { d.limits[0].learned = -1; },
    'record 9': (d) => { d.limits[0].record = 9; },
    'missing learned': (d) => { delete d.limits[0].learned; },
    'missing level': (d) => { delete d.limits[0].level; },
    'unknown key': (d) => { d.limits[0].bar = 1; },
    'ten entries': (d) => { d.limits = Array.from({ length: 10 }, (_, r) => ({ record: r % 9, level: 1, learned: 1 })); },
  };
  for (const [name, mutate] of Object.entries(bad)) {
    test(`rejects ${name}`, () => {
      const d = structuredClone(base);
      mutate(d);
      assert.notDeepEqual(descriptionProblems(d), [], name);
      assert.throws(() => buildSavemap(baseline, d));
    });
  }

  test('rejects the same record twice (overlapping writes)', () => {
    const d = structuredClone(base);
    d.limits[1].record = 0;
    const problems = descriptionProblems(d);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /limits\[1\]\.level overlaps limits\[0\]\.level/);
  });
});
