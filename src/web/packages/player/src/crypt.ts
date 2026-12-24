// Déchiffrement des modules protégés (F-144). Le navigateur s'en charge quand il le permet ; sur une adresse http:// simple
// (serveur interne sans certificat), `crypto.subtle` n'existe pas : mêmes calculs en JavaScript (FIPS 180-4, FIPS 197, RFC 2104, RFC 8018).
const K = new Uint32Array(64), H0 = new Uint32Array(8);
{ let n = 0; const frac = (x: number) => ((x - Math.floor(x)) * 4294967296) | 0; for (let p = 2; n < 64; p++) { let ok = true; for (let d = 2; d * d <= p; d++) if (p % d === 0) { ok = false; break; } if (!ok) continue; if (n < 8) H0[n] = frac(Math.sqrt(p)); K[n++] = frac(Math.cbrt(p)); } }
const W = new Int32Array(64);
function block(h: Uint32Array, b: Uint8Array, o: number) {
  for (let i = 0; i < 16; i++) W[i] = (b[o + 4 * i] << 24) | (b[o + 4 * i + 1] << 16) | (b[o + 4 * i + 2] << 8) | b[o + 4 * i + 3]; mix(h);
}
function mix(h: Uint32Array) {
  for (let i = 16; i < 64; i++) { const x = W[i - 15], y = W[i - 2]; W[i] = (W[i - 16] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + W[i - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0; }
  let a = h[0] | 0, b = h[1] | 0, c = h[2] | 0, d = h[3] | 0, e = h[4] | 0, f = h[5] | 0, g = h[6] | 0, k = h[7] | 0;
  for (let i = 0; i < 64; i++) { const t = (k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0, u = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0; k = g; g = f; f = e; e = (d + t) | 0; d = c; c = b; b = a; a = (t + u) | 0; }
  h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += k;
}
/** Empreinte de `m`, à partir d'un état qui a déjà lu `before` octets. */
function digest(m: Uint8Array, from: Uint32Array = H0, before = 0): Uint8Array {
  const h = Uint32Array.from(from), n = m.length, full = n - (n % 64); for (let i = 0; i < full; i += 64) block(h, m, i);
  const t = new Uint8Array(n - full + 9 > 64 ? 128 : 64); t.set(m.subarray(full)); t[n - full] = 128; const bits = (n + before) * 8, v = new DataView(t.buffer); v.setUint32(t.length - 8, Math.floor(bits / 4294967296)); v.setUint32(t.length - 4, bits >>> 0); for (let i = 0; i < t.length; i += 64) block(h, t, i);
  const o = new Uint8Array(32), w = new DataView(o.buffer); h.forEach((x, i) => w.setUint32(4 * i, x)); return o;
}
function pads(key: Uint8Array): [Uint32Array, Uint32Array] { const k = new Uint8Array(64); k.set(key.length > 64 ? digest(key) : key); const s = (x: number) => { const h = Uint32Array.from(H0); block(h, k.map(b => b ^ x), 0); return h; }; return [s(0x36), s(0x5c)]; }
export function hmacJs(key: Uint8Array, m: Uint8Array): Uint8Array { const [i, o] = pads(key); return digest(digest(m, i, 64), o, 64); }
/** PBKDF2-HMAC-SHA-256, 32 octets. */
export function pbkdf2Js(password: Uint8Array, salt: Uint8Array, rounds: number): Uint8Array {
  const [ip, op] = pads(password), first = new Uint8Array(salt.length + 4); first.set(salt); first[salt.length + 3] = 1; const u = new Uint32Array(8), s = digest(digest(first, ip, 64), op, 64), v = new DataView(s.buffer); for (let i = 0; i < 8; i++) u[i] = v.getUint32(4 * i); const r = Uint32Array.from(u), h = new Uint32Array(8);
  const pass = (from: Uint32Array) => { for (let i = 0; i < 8; i++) W[i] = u[i] | 0; W[8] = 0x80000000 | 0; W.fill(0, 9, 15); W[15] = 768; h.set(from); mix(h); u.set(h); }; // 32 octets lus après un bloc de clé
  for (let i = 1; i < rounds; i++) { pass(ip); pass(op); for (let j = 0; j < 8; j++) r[j] ^= u[j]; }
  const o = new Uint8Array(32), w = new DataView(o.buffer); r.forEach((x, i) => w.setUint32(4 * i, x)); return o;
}
const S = new Uint8Array(256), I = new Uint8Array(256), T = [0, 1, 2, 3].map(() => new Uint32Array(256));
{
  let p = 1, q = 1; do { p = (p ^ (p << 1) ^ (p & 128 ? 0x11b : 0)) & 255; q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9; S[p] = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4)) ^ 0x63; } while (p !== 1); S[0] = 0x63; S.forEach((v, i) => (I[v] = i));
  const mul = (a: number, b: number) => { let r = 0; for (; b; b >>= 1, a = (a << 1) ^ (a & 128 ? 0x11b : 0)) if (b & 1) r ^= a; return r & 255; };
  for (let i = 0; i < 256; i++) { const x = I[i], v = ((mul(x, 14) << 24) | (mul(x, 9) << 16) | (mul(x, 13) << 8) | mul(x, 11)) >>> 0; for (let j = 0; j < 4; j++) T[j][i] = j ? (v >>> (8 * j)) | (v << (32 - 8 * j)) : v; }
}
/** AES-256-CBC, remplissage PKCS #7. */
export function cbcJs(key: Uint8Array, iv: Uint8Array, c: Uint8Array): Uint8Array {
  if (!c.length || c.length % 16) throw new Error('longueur'); const w = new Uint32Array(60), kv = new DataView(key.buffer, key.byteOffset); for (let i = 0; i < 8; i++) w[i] = kv.getUint32(4 * i); let rc = 1; const sub = (x: number) => ((S[x >>> 24] << 24) | (S[(x >>> 16) & 255] << 16) | (S[(x >>> 8) & 255] << 8) | S[x & 255]) >>> 0;
  for (let i = 8; i < 60; i++) { let t = w[i - 1]; if (i % 8 === 0) { t = sub(((t << 8) | (t >>> 24)) >>> 0) ^ (rc << 24); rc <<= 1; } else if (i % 8 === 4) t = sub(t); w[i] = w[i - 8] ^ t; }
  const [A, B, C, D] = T, d = new Uint32Array(60); for (let r = 0; r <= 14; r++) for (let j = 0; j < 4; j++) { const x = w[4 * (14 - r) + j]; d[4 * r + j] = r === 0 || r === 14 ? x : A[S[x >>> 24]] ^ B[S[(x >>> 16) & 255]] ^ C[S[(x >>> 8) & 255]] ^ D[S[x & 255]]; }
  const v = new DataView(c.buffer, c.byteOffset, c.length), out = new Uint8Array(c.length), o = new DataView(out.buffer), iw = new DataView(iv.buffer, iv.byteOffset); let p0 = iw.getUint32(0), p1 = iw.getUint32(4), p2 = iw.getUint32(8), p3 = iw.getUint32(12);
  for (let q = 0; q < c.length; q += 16) {
    const c0 = v.getUint32(q), c1 = v.getUint32(q + 4), c2 = v.getUint32(q + 8), c3 = v.getUint32(q + 12); let a = c0 ^ d[0], b = c1 ^ d[1], e = c2 ^ d[2], f = c3 ^ d[3];
    for (let r = 4; r < 56; r += 4) { const x = A[a >>> 24] ^ B[(f >>> 16) & 255] ^ C[(e >>> 8) & 255] ^ D[b & 255] ^ d[r], y = A[b >>> 24] ^ B[(a >>> 16) & 255] ^ C[(f >>> 8) & 255] ^ D[e & 255] ^ d[r + 1], z = A[e >>> 24] ^ B[(b >>> 16) & 255] ^ C[(a >>> 8) & 255] ^ D[f & 255] ^ d[r + 2]; f = A[f >>> 24] ^ B[(e >>> 16) & 255] ^ C[(b >>> 8) & 255] ^ D[a & 255] ^ d[r + 3]; a = x; b = y; e = z; }
    const fin = (g: number, h: number, i: number, j: number, k: number, p: number) => (((I[g >>> 24] << 24) | (I[(h >>> 16) & 255] << 16) | (I[(i >>> 8) & 255] << 8) | I[j & 255]) ^ k ^ p) >>> 0;
    o.setUint32(q, fin(a, f, e, b, d[56], p0)); o.setUint32(q + 4, fin(b, a, f, e, d[57], p1)); o.setUint32(q + 8, fin(e, b, a, f, d[58], p2)); o.setUint32(q + 12, fin(f, e, b, a, d[59], p3)); p0 = c0; p1 = c1; p2 = c2; p3 = c3;
  }
  const n = out[out.length - 1]; if (n < 1 || n > 16) throw new Error('remplissage'); return out.subarray(0, out.length - n);
}

const B = (x: Uint8Array) => x as unknown as BufferSource;
const sub = (): SubtleCrypto | undefined => globalThis.crypto?.subtle;
export async function pbkdf2(password: Uint8Array, salt: Uint8Array, rounds: number): Promise<Uint8Array> { const s = sub(); if (!s) return pbkdf2Js(password, salt, rounds); return new Uint8Array(await s.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: B(salt), iterations: rounds }, await s.importKey('raw', B(password), 'PBKDF2', false, ['deriveBits']), 256)); }
export async function hmac(key: Uint8Array, m: Uint8Array): Promise<Uint8Array> { const s = sub(); if (!s) return hmacJs(key, m); return new Uint8Array(await s.sign('HMAC', await s.importKey('raw', B(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), B(m))); }
export async function cbc(key: Uint8Array, iv: Uint8Array, c: Uint8Array): Promise<Uint8Array> { const s = sub(); if (!s) return cbcJs(key, iv, c); return new Uint8Array(await s.decrypt({ name: 'AES-CBC', iv: B(iv) }, await s.importKey('raw', B(key), 'AES-CBC', false, ['decrypt']), B(c))); }
