// SHA-1 (FIPS 180-4, section 6.1) in plain JavaScript, for the boot
// executable hash gate (#319). It replaces Web Crypto so semantic/ names no
// platform API and a native frontend can run the same code. Not for
// security: the gate only tells one known disc from others.
// Original project code, GPL-2.0-or-later.

const rotl = (x, n) => (x << n) | (x >>> (32 - n));

/** SHA-1 of a Uint8Array (or any array-like of bytes 0..255) as 20 bytes. */
export function sha1(bytes) {
  const len = bytes.length;
  // Message plus 0x80, zero padding, and the 64-bit bit length, to a multiple of 64 bytes.
  const total = (((len + 8) >>> 6) + 1) << 6;
  const w = new Int32Array(80);
  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const byteAt = (i) => {
    if (i < len) return bytes[i] & 0xff;
    if (i === len) return 0x80;
    if (i < total - 8) return 0;
    // big-endian bit length; bits above 2^53 cannot occur for an array
    const shift = (total - 1 - i) * 8;
    if (shift >= 32) return Math.floor((len * 8) / 2 ** shift) & 0xff;
    return ((len * 8) % 2 ** 32 >>> shift) & 0xff;
  };
  for (let block = 0; block < total; block += 64) {
    if (block + 64 <= len) {
      for (let t = 0; t < 16; t++) {
        const i = block + t * 4;
        w[t] = ((bytes[i] & 0xff) << 24) | ((bytes[i + 1] & 0xff) << 16) | ((bytes[i + 2] & 0xff) << 8) | (bytes[i + 3] & 0xff);
      }
    } else {
      for (let t = 0; t < 16; t++) {
        const i = block + t * 4;
        w[t] = (byteAt(i) << 24) | (byteAt(i + 1) << 16) | (byteAt(i + 2) << 8) | byteAt(i + 3);
      }
    }
    for (let t = 16; t < 80; t++) w[t] = rotl(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16], 1);
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let t = 0; t < 80; t++) {
      let f;
      let k;
      if (t < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (t < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (t < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const tmp = (rotl(a, 5) + f + e + k + w[t]) | 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = tmp;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }
  const out = new Uint8Array(20);
  [h0, h1, h2, h3, h4].forEach((h, j) => {
    out[j * 4] = h >>> 24;
    out[j * 4 + 1] = (h >>> 16) & 0xff;
    out[j * 4 + 2] = (h >>> 8) & 0xff;
    out[j * 4 + 3] = h & 0xff;
  });
  return out;
}

/** SHA-1 of bytes as lower-case hex. */
export function sha1HexSync(bytes) {
  return Array.from(sha1(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
