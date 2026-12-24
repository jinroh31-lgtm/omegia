// Adaptateur SCORM 1.2 / 2004 (F-145, F-146) : découverte de l'API dans les fenêtres parentes et `opener`,
// file d'appels avec nouvel essai, journal local, aucun appel après Terminate (jury M-4),
// stockage local de secours lié à l'apprenant (jury T-11).

import type { LmsSession } from './xapi';
export type Standard = 'scorm12' | 'scorm2004';

export interface ScormApi12 {
  LMSInitialize(p: string): string; LMSFinish(p: string): string; LMSGetValue(e: string): string; LMSSetValue(e: string, v: string): string;
  LMSCommit(p: string): string; LMSGetLastError(): string; LMSGetErrorString(c: string): string; LMSGetDiagnostic(c: string): string;
}
export interface ScormApi2004 {
  Initialize(p: string): string; Terminate(p: string): string; GetValue(e: string): string; SetValue(e: string, v: string): string;
  Commit(p: string): string; GetLastError(): string; GetErrorString(c: string): string; GetDiagnostic(c: string): string;
}

export interface Outcome {
  completed: boolean;
  /** null = pas de critère de réussite (L1 : aucun contenu évalué) */
  passed: boolean | null;
  score?: { raw: number; min: number; max: number };
  progress?: number;
}

/** Statut transmis selon la norme et le choix de l'auteur (table de correspondance, documentée dans IF-F146). */
export interface StatusPolicy { onPass12: 'passed' | 'completed'; onFail12: 'failed' | 'incomplete' }
export const DEFAULT_POLICY: StatusPolicy = { onPass12: 'passed', onFail12: 'failed' };

export interface LogEntry { t: number; call: string; args: string[]; result: string; error?: string }

/** Recherche de l'API : fenêtre courante, parents (≤ 10 niveaux), puis opener et ses parents. */
export function findApi(win: Window, std: Standard): ScormApi12 | ScormApi2004 | null {
  const name = std === 'scorm12' ? 'API' : 'API_1484_11';
  const scan = (w: Window | null): unknown => {
    for (let i = 0; w && i < 10; i++) {
      try { const a = (w as unknown as Record<string, unknown>)[name]; if (a) return a; } catch { /* origine différente */ }
      if (w.parent === w) break; w = w.parent;
    }
    return null;
  };
  let api = scan(win);
  if (!api) { try { api = scan(win.opener as Window | null); } catch { api = null; } }
  return (api as ScormApi12 | ScormApi2004 | null) ?? null;
}

export function formatTime12(ms: number): string {
  const cs = Math.round(ms / 10); const h = Math.floor(cs / 360000); const m = Math.floor((cs % 360000) / 6000); const s = (cs % 6000) / 100;
  return `${String(h).padStart(4, '0')}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}
export function formatTime2004(ms: number): string {
  const cs = Math.round(ms / 10); const h = Math.floor(cs / 360000); const m = Math.floor((cs % 360000) / 6000); const s = (cs % 6000) / 100;
  return `PT${h}H${m}M${s.toFixed(2).replace(/\.00$/, '')}S`;
}

/** Valeurs à transmettre pour un résultat (F-146) — fonction pure, testée sur toute la table de vérité. */
export function mapOutcome(std: Standard, o: Outcome, policy: StatusPolicy = DEFAULT_POLICY): [string, string][] {
  const out: [string, string][] = [];
  if (std === 'scorm12') {
    let status: string;
    if (o.passed === true) status = policy.onPass12;
    else if (o.passed === false) status = policy.onFail12;
    else status = o.completed ? 'completed' : 'incomplete';
    out.push(['cmi.core.lesson_status', status]);
    if (o.score) {
      out.push(['cmi.core.score.raw', fmt(o.score.raw)], ['cmi.core.score.min', fmt(o.score.min)], ['cmi.core.score.max', fmt(o.score.max)]);
    }
  } else {
    out.push(['cmi.completion_status', o.completed ? 'completed' : 'incomplete']);
    out.push(['cmi.success_status', o.passed === null ? 'unknown' : o.passed ? 'passed' : 'failed']);
    if (o.score) {
      const span = o.score.max - o.score.min;
      out.push(['cmi.score.raw', fmt(o.score.raw)], ['cmi.score.min', fmt(o.score.min)], ['cmi.score.max', fmt(o.score.max)],
        ['cmi.score.scaled', fmt(span > 0 ? Math.max(-1, Math.min(1, (o.score.raw - o.score.min) / span)) : 0)]);
    }
    if (o.progress !== undefined) out.push(['cmi.progress_measure', fmt(Math.max(0, Math.min(1, o.progress)))]);
  }
  return out;
}
/** Relevé d'une réponse, indépendant de la norme (produit par @loriot/quiz). */
export interface InteractionRecord { id: string; type: string; response: string[] | [string, string][] | string; correct?: string[] | [string, string][] | string; result: 'correct' | 'incorrect' | 'neutral'; weighting: number; latencyMs: number; description: string }
const ascii = (s: string) => s.normalize('NFD').replace(/\p{Mn}/gu, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || '_';
/** Éléments `cmi.interactions.n.*` dans l'ordre exigé (identifiant et type d'abord). Fonction pure, testée. */
export function mapInteraction(std: Standard, i: InteractionRecord, at: Date): [string, string][] {
  const v12 = std === 'scorm12', p2 = (n: number) => String(n).padStart(2, '0');
  const type = v12 && (i.type === 'long-fill-in' || i.type === 'other') ? 'fill-in' : i.type;
  const enc = (r: InteractionRecord['response']): string => {
    if (typeof r === 'string') return v12 ? (type === 'true-false' ? r.charAt(0) : type === 'likert' ? ascii(r).slice(0, 255) : r.slice(0, 255)) : type === 'long-fill-in' ? r.slice(0, 4000) : type === 'numeric' ? r.replace(/\s/g, '').replace(',', '.') : type === 'likert' ? ascii(r).slice(0, 250) : r.slice(0, 250);
    const id = (s: string) => ascii(s).slice(0, v12 ? 40 : 250);
    if (r.length && Array.isArray(r[0])) return (r as [string, string][]).map(([a, b]) => id(a) + (v12 ? '.' : '[.]') + id(b)).join(v12 ? ',' : '[,]').slice(0, v12 ? 255 : 8000);
    return (r as string[]).map(id).join(v12 ? ',' : '[,]').slice(0, v12 ? 255 : 8000);
  };
  const id = i.id.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, v12 ? 255 : 4000), out: [string, string][] = [['id', id], ['type', type]];
  out.push([v12 ? 'time' : 'timestamp', v12 ? `${p2(at.getHours())}:${p2(at.getMinutes())}:${p2(at.getSeconds())}` : at.toISOString().slice(0, 19) + 'Z']);
  if (!v12 && i.description) out.push(['description', i.description.slice(0, 250)]);
  const res = enc(i.response); if (res !== '' && !(type === 'numeric' && !/^-?\d+(\.\d+)?$/.test(res.replace(',', '.')))) out.push([v12 ? 'student_response' : 'learner_response', type === 'numeric' ? res.replace(',', '.') : res]);
  if (i.correct !== undefined && type !== 'likert') { const c = enc(i.correct); if (c) out.push(['correct_responses.0.pattern', !v12 && type === 'numeric' ? `${c}[:]${c}` : c]); }
  out.push(['result', v12 && i.result === 'incorrect' ? 'wrong' : i.result], ['weighting', fmt(i.weighting)], ['latency', v12 ? formatTime12(i.latencyMs) : formatTime2004(i.latencyMs)]);
  return out;
}
function fmt(n: number) { return String(Math.round(n * 10000) / 10000); }

export interface AdapterOptions {
  standard: Standard; projectId: string; structureVersion: string; policy?: StatusPolicy;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  now?: () => number;
  onConnectionLost?: () => void;
}

/** Limite de `suspend_data` par norme. */
export const SUSPEND_LIMIT: Record<Standard, number> = { scorm12: 4096, scorm2004: 64000 };

export class ScormSession implements LmsSession {
  readonly log: LogEntry[] = [];
  private state: 'idle' | 'running' | 'terminated' = 'idle';
  private started = 0;
  private learner = 'anonyme';
  private lost = false;
  private readonly now: () => number;

  constructor(private api: ScormApi12 | ScormApi2004 | null, private opt: AdapterOptions) {
    this.now = opt.now ?? (() => Date.now());
  }

  get connected() { return !!this.api && this.state === 'running' && !this.lost; }
  /** Nom fourni par la plateforme (« Nom, Prénom » en 1.2), présenté « Prénom Nom ». */
  learnerName(): string { const n = this.get(this.is12() ? 'cmi.core.student_name' : 'cmi.learner_name'); const m = /^([^,]+),\s*(.+)$/.exec(n); return m ? `${m[2]} ${m[1]}` : n; }
  get terminated() { return this.state === 'terminated'; }
  get learnerId() { return this.learner; }

  private is12(): boolean { return this.opt.standard === 'scorm12'; }

  private call(name: string, args: string[], fn: () => string): string {
    if (this.state === 'terminated') { this.log.push({ t: this.now(), call: name, args, result: '', error: 'refusé : session terminée' }); return ''; }
    let result = '';
    try { result = String(fn()); }
    catch (e) { this.lost = true; this.log.push({ t: this.now(), call: name, args, result: '', error: String(e) }); this.opt.onConnectionLost?.(); return ''; }
    const err = this.lastError();
    this.log.push({ t: this.now(), call: name, args, result, ...(err && err !== '0' ? { error: err } : {}) });
    return result;
  }
  private lastError(): string {
    try { const a = this.api as ScormApi12 & ScormApi2004; return String(this.is12() ? a.LMSGetLastError() : a.GetLastError()); } catch { return ''; }
  }

  initialize(): boolean {
    if (!this.api || this.state !== 'idle') return false;
    const a = this.api as ScormApi12 & ScormApi2004;
    const ok = this.call(this.is12() ? 'LMSInitialize' : 'Initialize', [''], () => this.is12() ? a.LMSInitialize('') : a.Initialize('')) === 'true';
    if (!ok) return false;
    this.state = 'running'; this.started = this.now();
    this.learner = this.get(this.is12() ? 'cmi.core.student_id' : 'cmi.learner_id') || 'anonyme';
    // Dès l'ouverture : une session coupée (panne, onglet fermé, réouverture immédiate) reste à reprendre. `terminate` rectifie si le module est achevé.
    this.set(this.is12() ? 'cmi.core.exit' : 'cmi.exit', 'suspend');
    return true;
  }

  get(el: string): string {
    if (!this.connected) return '';
    const a = this.api as ScormApi12 & ScormApi2004;
    return this.call(this.is12() ? 'LMSGetValue' : 'GetValue', [el], () => this.is12() ? a.LMSGetValue(el) : a.GetValue(el));
  }

  /** SetValue avec jusqu'à 3 nouveaux essais ; échec ⇒ connexion considérée perdue (message apprenant, l1s). */
  set(el: string, v: string): boolean {
    if (!this.connected) return false;
    const a = this.api as ScormApi12 & ScormApi2004;
    for (let i = 0; i < 3; i++) {
      if (this.call(this.is12() ? 'LMSSetValue' : 'SetValue', [el, v], () => this.is12() ? a.LMSSetValue(el, v) : a.SetValue(el, v)) === 'true') return true;
      if (this.lost) break;
    }
    return false;
  }

  commit(): boolean {
    if (!this.connected) return false;
    const a = this.api as ScormApi12 & ScormApi2004;
    const ok = this.call(this.is12() ? 'LMSCommit' : 'Commit', [''], () => this.is12() ? a.LMSCommit('') : a.Commit('')) === 'true';
    if (!ok && !this.lost) { this.lost = true; this.opt.onConnectionLost?.(); }
    return ok;
  }

  entryIsResume(): boolean { return this.get(this.is12() ? 'cmi.core.entry' : 'cmi.entry') === 'resume'; }
  /** Un statut d'achèvement a-t-il déjà été enregistré par une session précédente ? */
  hasStatus(): boolean { return !['', 'unknown', 'not attempted'].includes(this.get(this.is12() ? 'cmi.core.lesson_status' : 'cmi.completion_status')); }
  location(): string { return this.get(this.is12() ? 'cmi.core.lesson_location' : 'cmi.location'); }
  suspendData(): string { return this.get('cmi.suspend_data'); }

  saveProgress(location: string, suspend: string): boolean {
    let ok = this.set(this.is12() ? 'cmi.core.lesson_location' : 'cmi.location', location);
    ok = this.set('cmi.suspend_data', suspend) && ok;
    ok = this.commit() && ok;
    this.writeLocal(suspend, !ok);
    return ok;
  }

  report(o: Outcome): boolean {
    let ok = true;
    for (const [k, v] of mapOutcome(this.opt.standard, o, this.opt.policy)) ok = this.set(k, v) && ok;
    return this.commit() && ok;
  }

  /** Statut et note déjà acquis à l'ouverture (jamais dégradés). */
  earned(): { completed: boolean; passed: boolean; score: number } {
    const st = this.get(this.is12() ? 'cmi.core.lesson_status' : 'cmi.completion_status'), ok = this.is12() ? st : this.get('cmi.success_status');
    return { completed: ['completed', 'passed'].includes(st), passed: ok === 'passed', score: Number(this.get(this.is12() ? 'cmi.core.score.raw' : 'cmi.score.raw')) || 0 };
  }

  /** Réponses transmises une à une (`cmi.interactions`), à la suite de celles déjà enregistrées. */
  interactions(list: InteractionRecord[]): boolean {
    if (!this.connected || !list.length) return false;
    let n = Number(this.get('cmi.interactions._count')) || 0; const at = new Date(this.now());
    for (const i of list) {
      for (const [k, v] of mapInteraction(this.opt.standard, i, at)) this.set(`cmi.interactions.${n}.${k}`, v);
      n++;
    }
    return this.commit();
  }

  terminate(suspend: boolean): void {
    if (!this.connected) { this.state = 'terminated'; return; }
    const a = this.api as ScormApi12 & ScormApi2004;
    const elapsed = this.now() - this.started;
    if (this.is12()) { this.set('cmi.core.session_time', formatTime12(elapsed)); this.set('cmi.core.exit', suspend ? 'suspend' : ''); }
    else { this.set('cmi.session_time', formatTime2004(elapsed)); this.set('cmi.exit', suspend ? 'suspend' : 'normal'); }
    this.call(this.is12() ? 'LMSFinish' : 'Terminate', [''], () => this.is12() ? a.LMSFinish('') : a.Terminate(''));
    this.state = 'terminated';
  }

  // ---- stockage local de secours (perte de la plateforme) ----
  /** Clé : apprenant + projet + version de structure (jury T-11) — jamais partagée entre apprenants d'un même poste. */
  localKey(): string { return `eapsilon:${this.opt.projectId}:${this.opt.structureVersion}:${this.learner}`; }

  private writeLocal(suspend: string, pending: boolean) {
    try { this.opt.storage?.setItem(this.localKey(), JSON.stringify({ suspend, pending })); } catch { /* quota, navigation privée */ }
  }
  /** État local en attente d'envoi (non transmis à cause d'une perte de liaison). */
  pendingLocal(): string | null {
    try {
      const raw = this.opt.storage?.getItem(this.localKey()); if (!raw) return null;
      const o = JSON.parse(raw) as { suspend: string; pending: boolean };
      return o.pending ? o.suspend : null;
    } catch { return null; }
  }
}

/** Choisit l'état à reprendre : le plus récent (numéro `seq`) entre plateforme et local — non-rejeu (T-11). */
export function pickNewest<T extends { seq: number }>(platform: T | null, local: T | null): T | null {
  if (!platform) return local; if (!local) return platform;
  return local.seq > platform.seq ? local : platform;
}
