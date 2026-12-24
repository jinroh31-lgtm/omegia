// Plateforme de formation simulée (F-209) : API SCORM 1.2 (`API`) et 2004 (`API_1484_11`), journal de chaque appel
// avec son résultat, détection des appels hors séquence, validation des éléments et des valeurs, état final,
// reprise simulée (fermeture puis réouverture de session).

export type SimStandard = 'scorm12' | 'scorm2004';
export interface SimLogEntry { seq: number; t: number; call: string; args: string[]; result: string; error: string; outOfSequence?: boolean }
export interface SimSnapshot { standard: SimStandard; data: Record<string, string>; sessions: number; exit: string }

const ERR12: Record<string, string> = {
  '0': 'Aucune erreur', '101': 'Exception générale', '201': 'Argument invalide', '202': "L'élément ne peut pas avoir d'enfants",
  '203': "L'élément n'est pas un tableau", '301': 'Non initialisé', '401': 'Non implémenté', '402': 'Mot-clé invalide',
  '403': 'Élément en lecture seule', '404': 'Élément en écriture seule', '405': 'Type de données incorrect',
};
const ERR2004: Record<string, string> = {
  '0': 'Aucune erreur', '101': 'Exception générale', '102': "Échec de l'initialisation", '103': 'Déjà initialisé',
  '104': 'Instance terminée', '111': 'Échec de la clôture', '112': 'Clôture avant initialisation', '113': 'Clôture après clôture',
  '122': 'Lecture avant initialisation', '123': 'Lecture après clôture', '132': 'Écriture avant initialisation', '133': 'Écriture après clôture',
  '142': 'Validation avant initialisation', '143': 'Validation après clôture', '201': 'Argument invalide', '301': 'Erreur de lecture',
  '351': "Erreur d'écriture", '391': 'Erreur de validation', '401': 'Élément non défini', '402': 'Élément non implémenté',
  '403': 'Valeur non initialisée', '404': 'Élément en lecture seule', '405': 'Élément en écriture seule', '406': 'Type de données incorrect',
  '407': 'Valeur hors limites', '408': 'Dépendance non établie',
};

type Rule = { ro?: boolean; wo?: boolean; vocab?: string[]; max?: number; re?: RegExp; range?: [number, number] };
const DEC = /^-?\d+(\.\d+)?$/;
const RULES12: Record<string, Rule> = {
  'cmi.core.student_id': { ro: true }, 'cmi.core.student_name': { ro: true }, 'cmi.core.credit': { ro: true }, 'cmi.core.entry': { ro: true },
  'cmi.core.total_time': { ro: true }, 'cmi.core.lesson_mode': { ro: true }, 'cmi.launch_data': { ro: true },
  'cmi.core.lesson_location': { max: 255 },
  'cmi.core.lesson_status': { vocab: ['passed', 'completed', 'failed', 'incomplete', 'browsed', 'not attempted'] },
  'cmi.core.score.raw': { re: DEC, range: [0, 100] }, 'cmi.core.score.min': { re: DEC, range: [0, 100] }, 'cmi.core.score.max': { re: DEC, range: [0, 100] },
  'cmi.core.exit': { wo: true, vocab: ['time-out', 'suspend', 'logout', ''] },
  'cmi.core.session_time': { wo: true, re: /^\d{2,4}:\d{2}:\d{2}(\.\d{1,2})?$/ },
  'cmi.suspend_data': { max: 4096 }, 'cmi.comments': { max: 4096 },
};
const RULES2004: Record<string, Rule> = {
  'cmi.learner_id': { ro: true }, 'cmi.learner_name': { ro: true }, 'cmi.credit': { ro: true }, 'cmi.entry': { ro: true },
  'cmi.mode': { ro: true }, 'cmi.total_time': { ro: true }, 'cmi.launch_data': { ro: true }, 'cmi.completion_threshold': { ro: true },
  'cmi.scaled_passing_score': { ro: true }, 'cmi.max_time_allowed': { ro: true },
  'cmi.location': { max: 1000 },
  'cmi.completion_status': { vocab: ['completed', 'incomplete', 'not attempted', 'unknown'] },
  'cmi.success_status': { vocab: ['passed', 'failed', 'unknown'] },
  'cmi.score.scaled': { re: DEC, range: [-1, 1] }, 'cmi.score.raw': { re: DEC }, 'cmi.score.min': { re: DEC }, 'cmi.score.max': { re: DEC },
  'cmi.progress_measure': { re: DEC, range: [0, 1] },
  'cmi.exit': { wo: true, vocab: ['time-out', 'suspend', 'logout', 'normal', ''] },
  'cmi.session_time': { wo: true, re: /^P(?:\d+Y)?(?:\d+M)?(?:\d+D)?(?:T(?:\d+H)?(?:\d+M)?(?:\d+(?:\.\d{1,2})?S)?)?$/ },
  'cmi.suspend_data': { max: 64000 },
};

/** Règles de `cmi.interactions.n.*` : type connu, résultat du vocabulaire, identifiant d'abord. */
const ITYPES = ['true-false', 'choice', 'fill-in', 'matching', 'performance', 'sequencing', 'likert', 'numeric'];
function interactionRule(std: SimStandard, field: string): Rule | null {
  const v12 = std === 'scorm12'; const id = /^[A-Za-z0-9_.:\-]+$/;
  switch (field) {
    case 'id': return { wo: v12, max: v12 ? 255 : 4000, re: id };
    case 'type': return { wo: v12, vocab: v12 ? ITYPES : [...ITYPES, 'long-fill-in', 'other'] };
    case 'time': return v12 ? { wo: true, re: /^\d{2}:\d{2}:\d{2}(\.\d{1,2})?$/ } : null;
    case 'timestamp': return v12 ? null : { re: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,2})?(Z|[+-]\d{2}(:\d{2})?)?$/ };
    case 'student_response': return v12 ? { wo: true, max: 255 } : null;
    case 'learner_response': return v12 ? null : { max: 8000 };
    case 'description': return v12 ? null : { max: 250 };
    case 'correct_responses.0.pattern': return { wo: v12, max: v12 ? 255 : 8000 };
    case 'result': return { wo: v12, vocab: v12 ? ['correct', 'wrong', 'unanticipated', 'neutral'] : ['correct', 'incorrect', 'unanticipated', 'neutral'] };
    case 'weighting': return { wo: v12, re: DEC };
    case 'latency': return { wo: v12, re: v12 ? /^\d{2,4}:\d{2}:\d{2}(\.\d{1,2})?$/ : RULES2004['cmi.session_time'].re };
  }
  return null;
}

export class SimulatedLms {
  readonly log: SimLogEntry[] = [];
  private phase: 'new' | 'running' | 'terminated' = 'new';
  private err = '0';
  private seq = 0;
  readonly data: Record<string, string>;
  readonly sessions: number;
  private exitValue = '';

  constructor(readonly standard: SimStandard, opts: { learnerId?: string; learnerName?: string; from?: SimSnapshot; now?: () => number } = {}) {
    this.now = opts.now ?? (() => Date.now());
    const prev = opts.from;
    this.sessions = (prev?.sessions ?? 0) + 1;
    const resume = prev?.exit === 'suspend';
    const d: Record<string, string> = { ...(prev?.data ?? {}) };
    if (standard === 'scorm12') {
      d['cmi.core.student_id'] = opts.learnerId ?? d['cmi.core.student_id'] ?? 'apprenant-1';
      d['cmi.core.student_name'] = opts.learnerName ?? d['cmi.core.student_name'] ?? 'Apprenant, Test';
      d['cmi.core.credit'] = 'credit'; d['cmi.core.lesson_mode'] = 'normal';
      d['cmi.core.entry'] = resume ? 'resume' : (prev ? '' : 'ab-initio');
      d['cmi.core.lesson_status'] ??= 'not attempted';
      d['cmi.core.total_time'] ??= '0000:00:00';
      if (!resume) { d['cmi.suspend_data'] = ''; d['cmi.core.lesson_location'] = ''; }
    } else {
      d['cmi.learner_id'] = opts.learnerId ?? d['cmi.learner_id'] ?? 'apprenant-1';
      d['cmi.learner_name'] = opts.learnerName ?? d['cmi.learner_name'] ?? 'Apprenant, Test';
      d['cmi.credit'] = 'credit'; d['cmi.mode'] = 'normal';
      d['cmi.entry'] = resume ? 'resume' : (prev ? '' : 'ab-initio');
      d['cmi.completion_status'] ??= 'unknown'; d['cmi.success_status'] ??= 'unknown';
      d['cmi.total_time'] ??= 'PT0S';
      if (!resume) { d['cmi.suspend_data'] = ''; d['cmi.location'] = ''; }
    }
    this.data = d;
  }
  private readonly now: () => number;

  private count() { let n = 0; while (this.data[`cmi.interactions.${n}.id`] !== undefined) n++; return n; }
  /** Règle d'un élément ; refus (indice non contigu, champ avant l'identifiant) signalé par une erreur. */
  private ruleOf(el: string, write: boolean): Rule | null {
    const m = /^cmi\.interactions\.(\d+)\.(.+)$/.exec(el); if (!m) return this.rules()[el] ?? null;
    const n = Number(m[1]), c = this.count(); if (n > c || (write && n === c && m[2] !== 'id')) return null;
    return interactionRule(this.standard, m[2]);
  }
  private rules() { return this.standard === 'scorm12' ? RULES12 : RULES2004; }
  private record(call: string, args: string[], result: string, oos = false) {
    this.log.push({ seq: ++this.seq, t: this.now(), call, args, result, error: this.err, ...(oos ? { outOfSequence: true } : {}) });
    return result;
  }
  get outOfSequence(): SimLogEntry[] { return this.log.filter(l => l.outOfSequence); }

  // ---- noyau commun ----
  private init(name: string): string {
    if (this.phase === 'running') { this.err = this.standard === 'scorm12' ? '101' : '103'; return this.record(name, [''], 'false', true); }
    if (this.phase === 'terminated') { this.err = this.standard === 'scorm12' ? '101' : '104'; return this.record(name, [''], 'false', true); }
    this.phase = 'running'; this.err = '0'; return this.record(name, [''], 'true');
  }
  private finish(name: string): string {
    if (this.phase === 'new') { this.err = this.standard === 'scorm12' ? '301' : '112'; return this.record(name, [''], 'false', true); }
    if (this.phase === 'terminated') { this.err = this.standard === 'scorm12' ? '101' : '113'; return this.record(name, [''], 'false', true); }
    this.phase = 'terminated'; this.err = '0';
    this.exitValue = this.data[this.standard === 'scorm12' ? 'cmi.core.exit' : 'cmi.exit'] ?? '';
    return this.record(name, [''], 'true');
  }
  private getValue(name: string, el: string): string {
    if (this.phase !== 'running') { this.err = this.standard === 'scorm12' ? '301' : this.phase === 'new' ? '122' : '123'; return this.record(name, [el], '', true); }
    const r = this.ruleOf(el, false);
    if (el === 'cmi.interactions._count') { this.err = '0'; return this.record(name, [el], String(this.count())); }
    if (el.endsWith('._count') || el.endsWith('._children')) { this.err = '0'; return this.record(name, [el], el.endsWith('._count') ? '0' : ''); }
    if (!r) { this.err = this.standard === 'scorm12' ? '401' : '401'; return this.record(name, [el], ''); }
    if (r.wo) { this.err = this.standard === 'scorm12' ? '404' : '405'; return this.record(name, [el], ''); }
    this.err = '0'; return this.record(name, [el], this.data[el] ?? '');
  }
  private setValue(name: string, el: string, v: string): string {
    if (this.phase !== 'running') { this.err = this.standard === 'scorm12' ? '301' : this.phase === 'new' ? '132' : '133'; return this.record(name, [el, v], 'false', true); }
    const r = this.ruleOf(el, true);
    if (!r) { this.err = this.standard === 'scorm12' ? '401' : '401'; return this.record(name, [el, v], 'false'); }
    if (r.ro) { this.err = this.standard === 'scorm12' ? '403' : '404'; return this.record(name, [el, v], 'false'); }
    const bad = (r.vocab && !r.vocab.includes(v)) || (r.re && !r.re.test(v)) || (r.max !== undefined && v.length > r.max);
    if (bad) { this.err = this.standard === 'scorm12' ? '405' : '406'; return this.record(name, [el, v], 'false'); }
    if (r.range && (Number(v) < r.range[0] || Number(v) > r.range[1])) { this.err = this.standard === 'scorm12' ? '405' : '407'; return this.record(name, [el, v], 'false'); }
    this.data[el] = v; this.err = '0'; return this.record(name, [el, v], 'true');
  }
  private commit(name: string): string {
    if (this.phase !== 'running') { this.err = this.standard === 'scorm12' ? '301' : this.phase === 'new' ? '142' : '143'; return this.record(name, [''], 'false', true); }
    this.err = '0'; return this.record(name, [''], 'true');
  }
  private errString(c: string) { return (this.standard === 'scorm12' ? ERR12 : ERR2004)[c] ?? ''; }

  /** Objet à publier dans la fenêtre (window.API ou window.API_1484_11). */
  api(): Record<string, (...a: string[]) => string> {
    if (this.standard === 'scorm12') return {
      LMSInitialize: () => this.init('LMSInitialize'), LMSFinish: () => this.finish('LMSFinish'),
      LMSGetValue: (e) => this.getValue('LMSGetValue', e), LMSSetValue: (e, v) => this.setValue('LMSSetValue', e, String(v)),
      LMSCommit: () => this.commit('LMSCommit'), LMSGetLastError: () => this.err,
      LMSGetErrorString: (c) => this.errString(c), LMSGetDiagnostic: (c) => this.errString(c || this.err),
    };
    return {
      Initialize: () => this.init('Initialize'), Terminate: () => this.finish('Terminate'),
      GetValue: (e) => this.getValue('GetValue', e), SetValue: (e, v) => this.setValue('SetValue', e, String(v)),
      Commit: () => this.commit('Commit'), GetLastError: () => this.err,
      GetErrorString: (c) => this.errString(c), GetDiagnostic: (c) => this.errString(c || this.err),
    };
  }

  /** État final affiché (statuts, score, données de reprise). */
  finalState() {
    const d = this.data;
    return this.standard === 'scorm12'
      ? { lessonStatus: d['cmi.core.lesson_status'], scoreRaw: d['cmi.core.score.raw'], location: d['cmi.core.lesson_location'], suspendData: d['cmi.suspend_data'], exit: this.exitValue, sessionTime: d['cmi.core.session_time'], terminated: this.phase === 'terminated' }
      : { completionStatus: d['cmi.completion_status'], successStatus: d['cmi.success_status'], scoreScaled: d['cmi.score.scaled'], scoreRaw: d['cmi.score.raw'], location: d['cmi.location'], suspendData: d['cmi.suspend_data'], exit: this.exitValue, sessionTime: d['cmi.session_time'], progress: d['cmi.progress_measure'], terminated: this.phase === 'terminated' };
  }

  snapshot(): SimSnapshot { return { standard: this.standard, data: { ...this.data }, sessions: this.sessions, exit: this.exitValue }; }

  /** Journal exportable (texte tabulé). */
  exportLog(): string {
    return ['n\theure\tappel\targuments\trésultat\terreur\thors séquence']
      .concat(this.log.map(l => [l.seq, new Date(l.t).toISOString(), l.call, l.args.join(' | '), l.result, l.error, l.outOfSequence ? 'oui' : ''].join('\t')))
      .join('\n');
  }
}
