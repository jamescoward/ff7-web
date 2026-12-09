// Unit (#319): semantic/sha1.js, the pure-JS SHA-1 behind the boot
// executable hash gate, against FIPS 180 known answers and node:crypto.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';
import { sha1, sha1HexSync } from '../../../semantic/sha1.js';
import { sha1Hex } from '../../../semantic/layer.js';

const ascii = (s) => new TextEncoder().encode(s);

describe('sha1 (FIPS 180 known answers)', () => {
  const vectors = [
    ['', 'da39a3ee5e6b4b0d3255bfef95601890afd80709'],
    ['abc', 'a9993e364706816aba3e25717850c26c9cd0d89d'],
    ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '84983e441c3bd26ebaae4aa1f95129e5e54670f1'],
    [
      'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
      'a49b2446a02c645bf419f995b67091253a04a259',
    ],
  ];
  for (const [msg, want] of vectors) {
    test(`"${msg.length > 12 ? `${msg.slice(0, 12)}...` : msg}" (${msg.length} bytes)`, () => {
      assert.equal(sha1HexSync(ascii(msg)), want);
    });
  }

  test('one million "a"', () => {
    assert.equal(sha1HexSync(new Uint8Array(1_000_000).fill(0x61)), '34aa973cd4c4daa4f61eeb2bdbad27316534016f');
  });

  test('returns 20 bytes', () => {
    const d = sha1(ascii('abc'));
    assert.ok(d instanceof Uint8Array);
    assert.equal(d.length, 20);
  });
});

describe('sha1 agrees with node:crypto around every padding boundary', () => {
  test('lengths 0..200 and a few large sizes, patterned bytes', () => {
    const sizes = [...Array(201).keys(), 1023, 1024, 1025, 65535, 65536, 65537, 300_001];
    for (const n of sizes) {
      const b = new Uint8Array(n);
      for (let i = 0; i < n; i++) b[i] = (i * 131 + 7) & 0xff;
      assert.equal(sha1HexSync(b), createHash('sha1').update(b).digest('hex'), `length ${n}`);
    }
  });

  test('a Node Buffer and a subarray view hash their own bytes', () => {
    const big = new Uint8Array(100).map((_, i) => i);
    const view = big.subarray(10, 74);
    assert.equal(sha1HexSync(view), createHash('sha1').update(view).digest('hex'));
    const buf = Buffer.from('synthetic');
    assert.equal(sha1HexSync(buf), createHash('sha1').update(buf).digest('hex'));
  });
});

describe('layer.js sha1Hex uses it', () => {
  test('same answer as sha1HexSync, without Web Crypto', async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
    try {
      assert.equal(await sha1Hex(ascii('abc')), 'a9993e364706816aba3e25717850c26c9cd0d89d');
    } finally {
      Object.defineProperty(globalThis, 'crypto', saved);
    }
  });
});
