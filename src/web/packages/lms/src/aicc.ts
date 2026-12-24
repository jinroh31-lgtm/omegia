// Suivi AICC (F-149) : protocole HACP de la norme CMI001, mêmes appels que SCORM vus par la coquille du lecteur.
// L'adresse et la session viennent des paramètres de lancement ; tout passe par des formulaires HTTP.
import type { InteractionRecord, LogEntry, Outcome, StatusPolicy } from './scorm';
import { DEFAULT_POLICY, formatTime12, mapInteraction, mapOutcome } from './scorm';
import type { LmsSession } from './xapi';

export interface AiccLaunch { url: string; sid: string }
/** Paramètres de lancement (casse libre d'une plateforme à l'autre) ; null si le module n'est pas ouvert par une plateforme AICC. */
export function aiccParams(search: string, base = window.location.href): AiccLaunch | null {
  const q = new Map(Array.from(new URLSearchParams(search), ([k, v]) => [k.toLowerCase(), v])); let url = q.get('aicc_url') ?? ''; const sid = q.get('aicc_sid') ?? ''; if (!url || !sid) return null;
  if (!/^https?:\/\//i.test(url)) url = /^[\w.-]+\.[a-z]{2,}(:\d+)?\//i.test(url) ? new URL(base).protocol + '//' + url : url;
  try { const u = new URL(url, base); return /^https?:$/.test(u.protocol) ? { url: u.href, sid } : null; } catch { return null; }
}
/** Réponse de la plateforme : lignes « clé=valeur », puis des groupes entre crochets dans aicc_data. */
export function readHacp(text: string): { error: string; core: Record<string, string>; lesson: string } {
  const error = /^\s*error\s*=\s*(\d+)/im.exec(text)?.[1] ?? '', at = /aicc_data\s*=/i.exec(text), data = at ? text.slice(at.index + at[0].length) : '', core: Record<string, string> = {}; let group = '', lesson: string[] = [];
  for (const l of data.split(/\r\n|\r|\n/)) { const g = /^\s*\[([^\]]+)\]\s*$/.exec(l); if (g) { group = g[1].toLowerCase(); continue; } if (group === 'core') { const m = /^\s*([\w.]+)\s*=\s*(.*)$/.exec(l); if (m) core[m[1].toLowerCase()] = m[2].trim(); } else if (group === 'core_lesson') lesson.push(l); }
  while (lesson.length && !lesson[lesson.length - 1].trim()) lesson = lesson.slice(0, -1); return { error, core, lesson: lesson.join('\n') };
}
const STATUS: Record<string, string> = { p: 'passed', c: 'completed', f: 'failed', i: 'incomplete', b: 'browsed', n: 'not attempted' };
const cell = (s: string) => `"${s.replace(/"/g, "'").replace(/[\r\n]+/g, ' ')}"`;

export interface AiccOptions { launch: AiccLaunch; projectId: string; structureVersion: string; policy?: StatusPolicy; storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>; now?: () => number; onConnectionLost?: () => void; http?: typeof fetch }
export class AiccSession implements LmsSession {
  readonly log: LogEntry[] = []; private state: 'idle' | 'running' | 'terminated' = 'idle'; private started = 0; private lost = false; private had = false; private sending: Promise<void> = Promise.resolve();
  private status = 'incomplete'; private location = ''; private suspend = ''; private score: { raw: string; max: string; min: string } | null = null; private name = ''; private student = ''; private best = { completed: false, passed: false, score: 0 };
  private readonly now: () => number; private readonly http: typeof fetch;
  constructor(private o: AiccOptions) { this.now = o.now ?? (() => Date.now()); this.http = o.http ?? ((...a) => fetch(...a)); }
  get connected() { return this.state === 'running'; }
  private body(command: string, data = '') { return new URLSearchParams({ command, version: '4.0', session_id: this.o.launch.sid, ...(data ? { aicc_data: data } : {}) }).toString(); }
  private async post(command: string, data = '', keepalive = false): Promise<string> {
    const r = await this.http(this.o.launch.url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: this.body(command, data), credentials: 'include', keepalive }), t = await r.text(), e = readHacp(t).error; this.log.push({ t: this.now(), call: command, args: [data], result: String(r.status), ...(e && e !== '0' ? { error: e } : {}) });
    if (!r.ok || (e && e !== '0')) throw new Error(`HACP ${command} : ${r.status} ${e}`); return t;
  }
  async initialize(): Promise<boolean> {
    if (this.state !== 'idle') return false; try { const d = readHacp(await this.post('GetParam')), c = d.core, st = STATUS[(c.lesson_status ?? '').trim().charAt(0).toLowerCase()] ?? '';
      this.had = !!st && st !== 'not attempted'; if (this.had) this.status = st; this.location = c.lesson_location ?? ''; this.suspend = d.lesson.trim(); this.name = c.student_name ?? ''; this.student = c.student_id ?? ''; const raw = Number((c.score ?? '').split(',')[0]); this.best = { completed: st === 'passed' || st === 'completed', passed: st === 'passed', score: Number.isFinite(raw) ? raw : 0 };
    } catch (e) { this.log.push({ t: this.now(), call: 'GetParam', args: [], result: '', error: String(e) }); this.o.onConnectionLost?.(); return false; }
    this.state = 'running'; this.started = this.now(); return true;
  }
  /** Toutes les valeurs à chaque envoi : la norme remplace le groupe entier. */
  private put(time = '') { return `[Core]\r\nLesson_Location=${this.location}\r\nLesson_Status=${this.status}\r\nScore=${this.score ? `${this.score.raw},${this.score.max},${this.score.min}` : ''}\r\nTime=${time || '00:00:00'}\r\n[Core_Lesson]\r\n${this.suspend}\r\n`; }
  private queue(command: string, data: string) { this.sending = this.sending.then(() => this.post(command, data)).then(() => { this.lost = false; this.keep(false); }, () => { this.keep(true); if (!this.lost) { this.lost = true; this.o.onConnectionLost?.(); } }); }
  private key() { return `omegia:${this.o.projectId}:${this.o.structureVersion}:aicc:${this.student}`; }
  private keep(pending: boolean) { try { if (pending) this.o.storage?.setItem(this.key(), this.suspend); else this.o.storage?.removeItem(this.key()); } catch { /* stockage indisponible */ } }
  hasStatus() { return this.had; } earned() { return { ...this.best }; } suspendData() { return this.suspend; } pendingLocal(): string | null { try { return this.o.storage?.getItem(this.key()) ?? null; } catch { return null; } }
  learnerName() { const m = /^([^,]+),\s*(.+)$/.exec(this.name); return m ? `${m[2]} ${m[1]}` : this.name; }
  saveProgress(location: string, suspend: string): boolean { if (!this.connected) return false; this.location = location; this.suspend = suspend; this.queue('PutParam', this.put()); return true; }
  report(o: Outcome): boolean {
    if (!this.connected) return false; const v = Object.fromEntries(mapOutcome('scorm12', o, this.o.policy ?? DEFAULT_POLICY)); this.status = v['cmi.core.lesson_status']; if (o.score) this.score = { raw: v['cmi.core.score.raw'], max: v['cmi.core.score.max'], min: v['cmi.core.score.min'] };
    this.queue('PutParam', this.put()); return true;
  }
  interactions(list: InteractionRecord[]): boolean {
    if (!this.connected || !list.length) return false; const at = new Date(this.now()), day = `${at.getFullYear()}/${String(at.getMonth() + 1).padStart(2, '0')}/${String(at.getDate()).padStart(2, '0')}`;
    const rows = list.map(i => { const v = Object.fromEntries(mapInteraction('scorm12', i, at)); return ['', this.student, day, v.time ?? '', v.id ?? '', '', v.type ?? '', v['correct_responses.0.pattern'] ?? '', v.student_response ?? '', v.result ?? '', v.weighting ?? '', v.latency ?? ''].map(cell).join(','); });
    this.queue('PutInteractions', '"course_id","student_id","date","time","interaction_id","objective_id","type_interaction","correct_response","student_response","result","weighting","latency"\r\n' + rows.join('\r\n') + '\r\n'); return true;
  }
  /** Fermeture : durée de la séance, puis fin de session ; `unloading` : page qui se ferme, envoi confié au navigateur. */
  terminate(_suspend = true, unloading = false): void {
    if (!this.connected) return; this.state = 'terminated'; const d = this.put(formatTime12(this.now() - this.started).replace(/^0{2}(\d\d:)/, '$1'));
    if (unloading) { void this.post('PutParam', d, true).catch(() => undefined); void this.post('ExitAU', '', true).catch(() => undefined); } else { this.queue('PutParam', d); this.queue('ExitAU', ''); }
  }
}
