// Suivi xAPI et cmi5 (F-148) : même contrat que ScormSession, relevés envoyés dans l'ordre à la base de suivi (LRS) reçue au lancement.
// Aucune adresse ni clé dans le module : tout vient des paramètres de lancement de la plateforme.
import type { InteractionRecord, LogEntry, Outcome } from './scorm';

/** Contrat commun des sessions de suivi (SCORM, xAPI, cmi5) vu par la coquille du lecteur. */
export interface LmsSession {
  readonly log: LogEntry[]; readonly connected: boolean;
  initialize(): boolean | Promise<boolean>; hasStatus(): boolean; earned(): { completed: boolean; passed: boolean; score: number };
  learnerName(): string; suspendData(): string; pendingLocal(): string | null; saveProgress(location: string, suspend: string): boolean;
  report(o: Outcome): boolean; interactions(list: InteractionRecord[]): boolean; terminate(suspend: boolean, unloading?: boolean): void; returnUrl?(): string | null;
}
export interface LaunchParams { kind: 'xapi' | 'cmi5'; endpoint: string; actor: Record<string, unknown>; registration: string; activityId: string; fetch?: string; auth?: string }
type Json = Record<string, unknown>;
const V = 'http://adlnet.gov/expapi/verbs/', C5 = 'https://w3id.org/xapi/cmi5/context/';
export const VERBS = Object.fromEntries(['initialized', 'completed', 'passed', 'failed', 'terminated', 'answered', 'progressed'].map(v => [v, V + v])) as Record<string, string>;
const DISPLAY: Record<string, string> = { initialized: 'a commencé', completed: 'a terminé', passed: 'a réussi', failed: 'a échoué', terminated: 'a quitté', answered: 'a répondu', progressed: 'a progressé' };

/** Paramètres de lancement ; null si le module n'est pas ouvert par une plateforme de suivi. */
export function launchParams(search: string, kind: 'xapi' | 'cmi5', activity: string): LaunchParams | null {
  const q = new URLSearchParams(search), endpoint = q.get('endpoint'), a = q.get('actor'); if (!endpoint || !a || !/^https?:\/\//i.test(endpoint)) return null;
  let actor: Json; try { actor = JSON.parse(a) as Json; } catch { return null; }
  // certains lanceurs xAPI emploient des tableaux (« name »: ["…"]) : ramenés à la forme normalisée
  for (const k of ['name', 'mbox']) if (Array.isArray(actor[k])) actor[k] = (actor[k] as unknown[])[0];
  if (Array.isArray(actor.account)) { const x = (actor.account as Json[])[0]; actor.account = { homePage: x.homePage ?? x.accountServiceHomePage, name: x.name ?? x.accountName }; }
  const f = q.get('fetch') ?? undefined; if (kind === 'cmi5' && (!f || !q.get('activityId') || !q.get('registration'))) return null;
  return { kind, endpoint: endpoint.replace(/\/*$/, '/'), actor, registration: q.get('registration') ?? '', activityId: q.get('activityId') ?? q.get('activity_id') ?? activity, fetch: f, auth: q.get('auth') ?? undefined };
}
export function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export const isoDuration = (ms: number) => `PT${(Math.max(0, ms) / 1000).toFixed(2).replace(/\.?0+$/, '')}S`;
const slug = (s: string) => s.normalize('NFD').replace(/\p{Mn}/gu, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || '_';

/** Définition et réponse d'une question, au format d'interaction xAPI. */
export function interactionStatement(i: InteractionRecord, base: string, lang: string): { object: Json; result: Json } {
  const enc = (r: InteractionRecord['response']): string => typeof r === 'string' ? (i.type === 'likert' ? slug(r) : i.type === 'numeric' ? r.replace(/\s/g, '').replace(',', '.') : r) : r.length && Array.isArray(r[0]) ? (r as [string, string][]).map(([a, b]) => slug(a) + '[.]' + slug(b)).join('[,]') : (r as string[]).map(slug).join('[,]');
  const def: Json = { type: 'http://adlnet.gov/expapi/activities/cmi.interaction', interactionType: i.type, name: { [lang]: i.description.slice(0, 200) }, description: { [lang]: i.description } };
  const c = i.correct === undefined ? '' : enc(i.correct); if (c) def.correctResponsesPattern = [i.type === 'numeric' ? `${c}[:]${c}` : c];
  const words = (l: string[]) => [...new Set(l)].map(t => ({ id: slug(t), description: { [lang]: t } })), flat = (x: InteractionRecord['response'] | undefined): string[] => (Array.isArray(x) && !Array.isArray(x[0]) ? (x as string[]) : []), pairs = (x: InteractionRecord['response'] | undefined): [string, string][] => (Array.isArray(x) && Array.isArray(x[0]) ? (x as [string, string][]) : []);
  if (i.type === 'choice' || i.type === 'sequencing') def.choices = words([...flat(i.correct), ...flat(i.response)]);
  if (i.type === 'likert' && typeof i.response === 'string' && i.response) def.scale = words([i.response]);
  if (i.type === 'matching') { const p = [...pairs(i.correct), ...pairs(i.response)]; def.source = words(p.map(x => x[0])); def.target = words(p.map(x => x[1])); }
  const result: Json = { response: enc(i.response), duration: isoDuration(i.latencyMs) }; if (i.result !== 'neutral') result.success = i.result === 'correct';
  return { object: { objectType: 'Activity', id: `${base}${base.includes('?') ? '&' : '/'}${encodeURIComponent(i.id)}`, definition: def }, result };
}

export interface XapiOptions { launch: LaunchParams; projectId: string; structureVersion: string; title: string; lang: string; storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>; now?: () => number; onConnectionLost?: () => void; http?: typeof fetch }

export class XapiSession implements LmsSession {
  readonly log: LogEntry[] = []; private auth = ''; private started = 0; private state: 'idle' | 'running' | 'terminated' = 'idle'; private lost = false;
  private queue: Json[] = []; private sending: Promise<void> = Promise.resolve(); private suspend = ''; private saved: { completed?: boolean; passed?: boolean; score?: number } = {}; private hadState = false;
  private template: Json = {}; private mode = 'Normal'; private mastery: number | null = null; private ret: string | null = null; private sent = new Set<string>(); private failed: Json | null = null;
  private readonly now: () => number; private readonly http: typeof fetch; private readonly L: LaunchParams;
  constructor(private o: XapiOptions) { this.now = o.now ?? (() => Date.now()); this.http = o.http ?? ((...a) => fetch(...a)); this.L = o.launch; }
  get connected() { return this.state === 'running'; }
  private get c5() { return this.L.kind === 'cmi5'; }
  private note(call: string, args: string[], result: string, error?: string) { this.log.push({ t: this.now(), call, args, result, ...(error ? { error } : {}) }); }
  private head(json = false): Record<string, string> { return { Authorization: this.auth, 'X-Experience-API-Version': '1.0.3', ...(json ? { 'Content-Type': 'application/json' } : {}) }; }
  private url(path: string, q: Record<string, string>) { return this.L.endpoint + path + '?' + new URLSearchParams(q).toString(); }
  private stateQ(id: string): Record<string, string> { return { activityId: this.L.activityId, agent: JSON.stringify(this.L.actor), stateId: id, ...(this.L.registration ? { registration: this.L.registration } : {}) }; }
  private async getJson(path: string, q: Record<string, string>): Promise<Json | null> { const r = await this.http(this.url(path, q), { headers: this.head() }); this.note('GET ' + path, [q.stateId ?? q.profileId ?? ''], String(r.status)); if (r.status === 404) return null; if (!r.ok) throw new Error('HTTP ' + r.status); const t = await r.text(); return t ? (JSON.parse(t) as Json) : null; }

  async initialize(): Promise<boolean> {
    if (this.state !== 'idle') return false;
    try {
      if (this.c5) {
        const r = await this.http(this.L.fetch!, { method: 'POST' }), j = (await r.json()) as Json; this.note('POST fetch', [], String(r.status)); if (typeof j['auth-token'] !== 'string') throw new Error('jeton refusé');
        this.auth = 'Basic ' + j['auth-token'];
        const d = await this.getJson('activities/state', this.stateQ('LMS.LaunchData')); if (!d) throw new Error('LMS.LaunchData absent');
        this.template = (d.contextTemplate as Json) ?? {}; this.mode = (d.launchMode as string) ?? 'Normal'; this.mastery = typeof d.masteryScore === 'number' ? d.masteryScore : null; this.ret = typeof d.returnURL === 'string' && /^https?:/i.test(d.returnURL) ? d.returnURL : null;
        await this.getJson('agents/profile', { profileId: 'cmi5LearnerPreferences', agent: JSON.stringify(this.L.actor) }).catch(() => null); // lecture exigée par la norme ; aucune préférence requise ici
      } else this.auth = this.L.auth ?? '';
      const st = await this.getJson('activities/state', this.stateQ('omegia.reprise')).catch(() => null);
      if (st) { this.hadState = true; this.suspend = (st.suspend as string) ?? ''; this.saved = (st.earned as typeof this.saved) ?? {}; }
    } catch (e) { this.note('initialize', [], '', String(e)); this.o.onConnectionLost?.(); return false; }
    this.state = 'running'; this.started = this.now();
    if (!this.c5) { try { const old = JSON.parse(this.o.storage?.getItem(this.key('file')) ?? '[]') as Json[]; if (old.length) { this.queue.push(...old); this.o.storage?.removeItem(this.key('file')); } } catch { /* stockage illisible */ } }
    this.push('initialized'); this.flush(); return true;
  }
  private key(x: string) { return `omegia:${this.o.projectId}:${JSON.stringify(this.L.actor).length}:${this.L.registration}:${x}`; }

  /** Relevé construit selon le verbe : contexte de la plateforme, catégories cmi5, durée quand la norme l'exige. */
  statement(verb: string, extra: { result?: Json; object?: Json } = {}): Json {
    const t = JSON.parse(JSON.stringify(this.template)) as { contextActivities?: Record<string, Json[]>; extensions?: Json }, defined = verb !== 'answered' && verb !== 'progressed', move = ['completed', 'passed', 'failed'].includes(verb);
    const ctx: Json = { ...t, ...(this.L.registration ? { registration: this.L.registration } : {}), language: this.o.lang, platform: 'Omegia' }; const act = { ...(t.contextActivities ?? {}) };
    if (this.c5 && defined) act.category = [...(act.category ?? []).filter(c => !String(c.id).startsWith(C5 + 'categories/')), { id: C5 + 'categories/cmi5' }, ...(move ? [{ id: C5 + 'categories/moveon' }] : [])];
    if (!defined) act.parent = [...(act.parent ?? []), { objectType: 'Activity', id: this.L.activityId }];
    if (Object.keys(act).length) ctx.contextActivities = act;
    if (this.c5 && this.mastery !== null && (verb === 'passed' || verb === 'failed')) ctx.extensions = { ...(t.extensions ?? {}), [C5 + 'extensions/masteryscore']: this.mastery };
    return { id: uuid(), actor: this.L.actor, verb: { id: VERBS[verb], display: { [this.o.lang]: this.o.lang === 'fr' ? DISPLAY[verb] : verb } }, object: extra.object ?? { objectType: 'Activity', id: this.L.activityId, definition: { type: 'http://adlnet.gov/expapi/activities/course', name: { [this.o.lang]: this.o.title } } }, ...(extra.result ? { result: extra.result } : {}), context: ctx, timestamp: new Date(this.now()).toISOString() };
  }
  private push(verb: string, extra: { result?: Json; object?: Json } = {}) { this.queue.push(this.statement(verb, extra)); this.note('statement', [verb], 'file'); }
  /** Envoi groupé et ordonné ; un échec garde la file pour l'envoi suivant. */
  private flush(keepalive = false): void {
    const run = async () => {
      if (!this.queue.length) return; const batch = this.queue.splice(0); // retirés tout de suite : une fermeture pendant l'envoi ne les expédie pas deux fois
      // « keepalive » aussi en cours de route : un envoi parti juste avant la fermeture va au bout au lieu d'être coupé puis renvoyé
      const post = async (l: Json[]) => { const body = JSON.stringify(l), r = await this.http(this.L.endpoint + 'statements', { method: 'POST', headers: this.head(true), body, keepalive: keepalive || body.length < 30000 }); this.note('POST statements', [String(l.length)], String(r.status)); if (!r.ok && r.status !== 409) throw new Error('HTTP ' + r.status); return r.status; };
      // 409 : un relevé déjà enregistré fait refuser tout le lot ; les autres repartent donc un par un
      try { if (await post(batch) === 409 && batch.length > 1) while (batch.length) { await post(batch.slice(0, 1)); batch.shift(); } this.lost = false; }
      catch (e) { this.queue.unshift(...batch); this.note('POST statements', [String(batch.length)], '', String(e)); if (!this.lost) { this.lost = true; this.o.onConnectionLost?.(); } this.keep(); }
    };
    // à la fermeture il n'y a plus de second essai : un envoi par relevé, pour qu'un relevé refusé n'emporte pas les autres (la norme cmi5 impose l'ordre, donc un seul lot)
    if (keepalive && !this.c5 && this.queue.length < 9) { const all = this.queue.splice(0); for (const x of all) { this.queue = [x]; void run(); } }
    else if (keepalive) void run(); else this.sending = this.sending.then(run);
  }
  /** File locale (xAPI seulement : la norme cmi5 interdit d'écrire après la fin de la session). */
  private keep() { if (!this.c5) try { this.o.storage?.setItem(this.key('file'), JSON.stringify(this.queue.slice(-200))); } catch { /* quota */ } }

  hasStatus() { return this.hadState; }
  earned() { return { completed: !!this.saved.completed, passed: !!this.saved.passed, score: this.saved.score ?? 0 }; }
  learnerName() { const n = this.L.actor.name; return typeof n === 'string' ? n : ''; }
  suspendData() { return this.suspend; }
  pendingLocal(): string | null { try { return this.o.storage?.getItem(this.key('etat')) ?? null; } catch { return null; } }
  returnUrl() { return this.ret; }
  private saving = false;
  private save(keepalive = false) {
    if (!keepalive && this.saving) return; // un enregistrement attend déjà son tour : il prendra l'état le plus récent
    if (!keepalive) this.saving = true;
    const run = async () => { if (!keepalive) this.saving = false; const body = JSON.stringify({ suspend: this.suspend, earned: this.saved }); try { const r = await this.http(this.url('activities/state', this.stateQ('omegia.reprise')), { method: 'POST', headers: this.head(true), body, keepalive }); this.note('POST state', [], String(r.status)); if (!r.ok) throw new Error('HTTP ' + r.status); this.o.storage?.removeItem(this.key('etat')); } catch (e) { this.note('POST state', [], '', String(e)); try { this.o.storage?.setItem(this.key('etat'), this.suspend); } catch { /* quota */ } } };
    if (keepalive) void run(); else this.sending = this.sending.then(run);
  }
  saveProgress(_location: string, suspend: string): boolean { if (!this.connected) return false; this.suspend = suspend; this.save(); return true; }

  report(o: Outcome): boolean {
    if (!this.connected) return false; const time = isoDuration(this.now() - this.started), scaled = o.score ? Math.max(-1, Math.min(1, (o.score.raw - o.score.min) / Math.max(1e-9, o.score.max - o.score.min))) : undefined;
    const score = o.score ? { scaled: Math.round(scaled! * 10000) / 10000, raw: Math.round(o.score.raw * 100) / 100, min: o.score.min, max: o.score.max } : undefined; if (this.c5 && this.mode !== 'Normal') return true;
    let ok = o.passed; if (ok !== null && this.mastery !== null && scaled !== undefined) ok = scaled + 1e-9 >= this.mastery;
    // cmi5 : « réussi » et « terminé » une seule fois par inscription ; « réussi » et « échoué » s'excluent dans une session :
    // l'échec attend donc la fermeture, l'apprenant pouvant encore recommencer et réussir.
    if (ok === true && !this.saved.passed) { this.saved.passed = true; this.push('passed', { result: { success: true, ...(score ? { score } : {}), duration: time } }); }
    else if (ok === false && !this.saved.passed && this.c5) this.failed = score ?? {};
    else if (ok === false && !this.saved.passed && !this.sent.has('failed')) { this.sent.add('failed'); this.push('failed', { result: { success: false, ...(score ? { score } : {}), duration: time } }); }
    if (o.completed && !this.saved.completed) { this.saved.completed = true; this.push('completed', { result: { completion: true, duration: time } }); }
    if (score) this.saved.score = Math.max(this.saved.score ?? 0, score.raw);
    this.flush(); this.save(); return true;
  }
  interactions(list: InteractionRecord[]): boolean { if (!this.connected || (this.c5 && this.mode !== 'Normal')) return false; for (const i of list) this.push('answered', interactionStatement(i, this.L.activityId, this.o.lang)); this.flush(); return true; }
  /** `unloading` : page qui se ferme, envoi immédiat ; sinon à la suite des envois en cours. */
  terminate(_suspend = true, unloading = false): void {
    if (!this.connected) return;
    if (this.failed && !this.saved.passed) this.push('failed', { result: { success: false, ...(Object.keys(this.failed).length ? { score: this.failed } : {}), duration: isoDuration(this.now() - this.started) } });
    this.push('terminated', { result: { duration: isoDuration(this.now() - this.started) } }); this.state = 'terminated'; this.save(unloading); this.flush(unloading);
  }
}
