// @ts-nocheck — bibliothèque de référence de Node, sans déclarations de types ici
import { createCipheriv, createHmac, pbkdf2Sync, randomBytes } from 'crypto';
import { describe, expect, it } from 'vitest';
import { cbc, cbcJs, hmac, hmacJs, pbkdf2, pbkdf2Js } from '../src/crypt';
import { pause, refusal, type LockFile } from '../src/vault';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex'), u = (b: Buffer) => new Uint8Array(b);
describe('F-144 calculs en JavaScript identiques à une bibliothèque de référence', () => {
  it('HMAC-SHA-256, toutes longueurs autour des blocs', async () => { for (const n of [0, 1, 31, 32, 54, 55, 56, 63, 64, 65, 119, 120, 128, 1000]) for (const k of [16, 32, 64, 100]) { const key = u(randomBytes(k)), m = u(randomBytes(n)), r = createHmac('sha256', key).update(m).digest('hex'); expect(hex(hmacJs(key, m))).toBe(r); expect(hex(await hmac(key, m))).toBe(r); } });
  it('PBKDF2', async () => { for (const [p, n] of [['a', 1], ['Été 42', 2], ['x'.repeat(90), 1000]] as const) { const pw = new TextEncoder().encode(p), s = u(randomBytes(16)), r = pbkdf2Sync(pw, s, n, 32, 'sha256').toString('hex'); expect(hex(pbkdf2Js(pw, s, n))).toBe(r); expect(hex(await pbkdf2(pw, s, n))).toBe(r); } });
  it('AES-256-CBC', async () => { for (const n of [0, 1, 15, 16, 17, 4096, 5001]) { const k = u(randomBytes(32)), iv = u(randomBytes(16)), m = randomBytes(n), c = createCipheriv('aes-256-cbc', k, iv), e = u(Buffer.concat([c.update(m), c.final()])); expect(hex(cbcJs(k, iv, e))).toBe(m.toString('hex')); expect(hex(await cbc(k, iv, e))).toBe(m.toString('hex')); } });
});
describe('F-144 dates, sites, essais', () => {
  const l = (x: Partial<LockFile>): LockFile => ({ format: 'eapsilon.lock', version: 1, lang: 'fr', ...x }), at = (s: string) => new Date(s);
  it('bornes de dates à l’heure de l’appareil', () => { const x = l({ from: '2027-01-04T08:30', until: '2027-01-05T18:00' }); expect(refusal(x, at('2027-01-04T08:29'), '')).toBe('dates'); expect(refusal(x, at('2027-01-04T08:30'), '')).toBeNull(); expect(refusal(x, at('2027-01-05T18:01'), '')).toBe('dates'); });
  it('site, sous-domaine, ressemblance trompeuse, ouverture locale', () => { const x = l({ domains: ['exemple.fr'] }), n = at('2027-01-01T00:00'); expect(refusal(x, n, 'exemple.fr')).toBeNull(); expect(refusal(x, n, 'cours.Exemple.fr')).toBeNull(); expect(refusal(x, n, 'pas-exemple.fr')).toBe('place'); expect(refusal(x, n, 'exemple.fr.autre.com')).toBe('place'); expect(refusal(x, n, '')).toBe('place'); });
  it('attente croissante, bornée', () => expect([0, 1, 2, 3, 4, 5, 6, 9].map(pause)).toEqual([0, 0, 0, 2, 4, 8, 16, 30]));
});
