// Accès au module protégé (F-144) : dates, domaines, mot de passe. Rien du module n'est lu ni affiché avant la validation (I-35).
import { LRT } from '@loriot/engine';
import { cbc, hmac, pbkdf2 } from './crypt';

export interface LockFile { format: 'eapsilon.lock'; version: 1; lang: string; from?: string; until?: string; domains?: string[]; password?: { salt: string; iterations: number; check: string } }
type T = Record<string, string>;
const TEXT: Record<'fr' | 'en', T> = {
  fr: { title: 'Module protégé', label: 'Mot de passe', go: 'Ouvrir le module', show: 'Afficher le mot de passe', wait: 'Vérification…', bad: 'Ce mot de passe ne convient pas.', later: 'Nouvel essai possible dans {n} s.', closed: 'Ce module n’est pas disponible.', dates: 'Il n’est pas ouvert à la date de cet appareil. Vérifiez la date et l’heure, ou contactez la personne qui vous l’a transmis.', place: 'Il ne peut pas être ouvert depuis cet emplacement. Contactez la personne qui vous l’a transmis.', broken: 'Un fichier du module est abîmé ou incomplet. Demandez un nouvel exemplaire à la personne qui vous l’a transmis.' },
  en: { title: 'Protected module', label: 'Password', go: 'Open the module', show: 'Show the password', wait: 'Checking…', bad: 'This password is not correct.', later: 'You can try again in {n} s.', closed: 'This module is not available.', dates: 'It is not open on the date set on this device. Check the date and time, or contact the person who sent it to you.', place: 'It cannot be opened from this location. Contact the person who sent it to you.', broken: 'A file of the module is damaged or missing. Ask the person who sent it to you for a new copy.' },
};
/** Motif de refus, ou null. Dates sans fuseau : heure de l'appareil. */
export function refusal(l: LockFile, now: Date, host: string): 'dates' | 'place' | null {
  if (l.from && now < new Date(l.from)) return 'dates'; if (l.until && now > new Date(l.until)) return 'dates'; const h = host.toLowerCase(); if (l.domains?.length && !l.domains.some(d => h === d || h.endsWith('.' + d))) return 'place'; return null;
}
/** Attente avant l'essai suivant : libre deux fois, puis 2, 4, 8… 30 s. */
export const pause = (failed: number) => (failed < 3 ? 0 : Math.min(30, 2 ** (failed - 2)));
const bytes = (s: string) => { const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };
const same = (a: Uint8Array, b: Uint8Array) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };
const utf = new TextEncoder();

export class Vault {
  private seen = new Map<string, Promise<unknown>>(); private urls = new Map<string, Promise<string>>(); private map: Record<string, [string, string]> = {};
  private constructor(private enc: Uint8Array, private mac: Uint8Array) { }
  /** null : mot de passe refusé. */
  static async open(l: NonNullable<LockFile['password']>, master: Uint8Array): Promise<Vault | null> {
    const enc = await hmac(master, utf.encode('chiffrement')), mac = await hmac(master, utf.encode('controle')); if (!same((await hmac(mac, utf.encode('eapsilon'))).subarray(0, 16), bytes(l.check))) return null;
    const v = new Vault(enc, mac); v.map = JSON.parse(new TextDecoder().decode(await v.plain(await LRT.get('vault')))) as Vault['map']; return v;
  }
  private async plain(v: unknown): Promise<Uint8Array> { const b = bytes((v as { $x: string }).$x), n = b.length - 32; if (!same(await hmac(this.mac, b.subarray(0, n)), b.subarray(n))) throw new Error('fichier du module altéré'); return cbc(this.enc, b.subarray(0, 16), b.subarray(16, n)); }
  read(key: string, v: unknown): Promise<unknown> {
    let p = this.seen.get(key); if (!p) { p = this.plain(v).then(b => JSON.parse(new TextDecoder().decode(b)) as unknown).then(o => (/(^|\/)(player|course|search|langs)$/.test(key) ? o : this.ready(o))); this.seen.set(key, p); } return p;
  }
  url(path: string): Promise<string> {
    let p = this.urls.get(path); if (!p) { const [id, type] = this.map[path]; p = LRT.raw('x/' + id).then(v => this.plain(v)).then(b => URL.createObjectURL(new Blob([b as unknown as BlobPart], { type }))); this.urls.set(path, p); } return p;
  }
  has(path: string) { return Object.prototype.hasOwnProperty.call(this.map, path); }
  /** Remplace, dans `o`, chaque fichier du module par son contenu déchiffré (adresse interne au navigateur). */
  async ready<X>(o: X): Promise<X> {
    const jobs: Promise<void>[] = []; const walk = (n: unknown) => { if (!n || typeof n !== 'object') return; const r = n as Record<string, unknown>; for (const k of Object.keys(r)) { const v = r[k]; if (typeof v === 'string') { if (this.has(v)) jobs.push(this.url(v).then(u => { r[k] = u; })); } else walk(v); } }; walk(o); await Promise.all(jobs); return o;
  }
}
/** Ouvre le verrou ; ne rend la main que si le module peut être lu. */
export async function unlock(mount: HTMLElement): Promise<Vault | null> {
  const l = await LRT.get<LockFile>('lock'), t = TEXT[l.lang.toLowerCase().startsWith('fr') ? 'fr' : 'en']; document.documentElement.lang = l.lang; document.title = t.title;
  const h = <K extends keyof HTMLElementTagNameMap>(n: K, a: Record<string, string> = {}, text = '') => { const e = document.createElement(n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
  const box = h('main', { class: 'lp-langs lp-lockbox' }), card = h('form', { class: 'lp-langs-card', novalidate: '' }), title = h('h1', { class: 'lp-langs-h' }, t.title); card.appendChild(title); box.appendChild(card); const stop = (m: string) => { title.textContent = t.closed; card.append(h('p', {}, m)); mount.appendChild(box); return new Promise<never>(() => undefined); };
  const no = refusal(l, new Date(), window.location.hostname); if (no) return stop(t[no]); if (!l.password) return null; const pw = l.password, store = 'eapsilon:cle:' + pw.check;
  const enter = async (master: Uint8Array) => { const v = await Vault.open(pw, master); if (v) { try { sessionStorage.setItem(store, btoa(String.fromCharCode(...master))); } catch { /* stockage indisponible */ } LRT.vault = v; } return v; };
  // même onglet rechargé : pas de nouvelle saisie ; l'onglet fermé, tout est oublié
  try { const k = sessionStorage.getItem(store); if (k) { const v = await enter(bytes(k)); if (v) return v; } } catch { /* idem */ }
  const label = h('label', { for: 'lp-pw' }, t.label), input = h('input', { id: 'lp-pw', type: 'password', class: 'lp-search', autocomplete: 'off', 'aria-describedby': 'lp-pw-m' }), msg = h('p', { id: 'lp-pw-m', class: 'lp-lock-m', role: 'status' }), see = h('input', { type: 'checkbox', id: 'lp-pw-s' }), seeL = h('label', { for: 'lp-pw-s' }, t.show), row = h('p', { class: 'lp-lock-s' }), go = h('button', { type: 'submit', class: 'lp-btn-primary' }, t.go); row.append(see, seeL); card.append(label, input, row, msg, go); see.addEventListener('change', () => { input.type = see.checked ? 'text' : 'password'; }); mount.appendChild(box); input.focus();
  return new Promise<Vault>(done => {
    let failed = 0, busy = false; card.addEventListener('submit', ev => { ev.preventDefault(); if (busy || !input.value) { input.focus(); return; } busy = true; go.setAttribute('aria-disabled', 'true'); msg.textContent = t.wait; void (async () => {
      await new Promise(r => setTimeout(r, 30)); let v: Vault | null = null; try { v = await enter(await pbkdf2(utf.encode(input.value.normalize('NFC')), bytes(pw.salt), pw.iterations)); } catch { msg.textContent = t.broken; return; }
      if (v) { box.remove(); done(v); return; } failed++; input.setAttribute('aria-invalid', 'true'); input.select(); for (let n = pause(failed); n > 0; n--) { msg.textContent = `${t.bad} ${t.later.replace('{n}', String(n))}`; await new Promise(r => setTimeout(r, 1000)); } msg.textContent = t.bad; busy = false; go.removeAttribute('aria-disabled'); input.focus();
    })(); });
  });
}
