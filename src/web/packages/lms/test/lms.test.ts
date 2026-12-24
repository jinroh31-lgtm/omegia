import { describe, expect, it } from 'vitest';
import { SimulatedLms } from '@loriot/lms-sim';
import { decodeState, encodeState, encodeWithinBudget, findApi, formatTime12, formatTime2004, mapOutcome, pickNewest, ScormSession, SUSPEND_LIMIT, type Outcome, type ResumeState, type Standard } from '@loriot/lms';

class MemStorage { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, v); } removeItem(k: string) { this.m.delete(k); } }

function session(std: Standard, sim = new SimulatedLms(std), storage = new MemStorage()) {
  const s = new ScormSession(sim.api() as never, { standard: std, projectId: 'p1', structureVersion: 'v1', storage });
  return { s, sim, storage };
}

describe('F-146 table de correspondance (table de vérité)', () => {
  const cases: [Outcome, Record<string, string>, Record<string, string>][] = [
    [{ completed: false, passed: null }, { 'cmi.core.lesson_status': 'incomplete' }, { 'cmi.completion_status': 'incomplete', 'cmi.success_status': 'unknown' }],
    [{ completed: true, passed: null }, { 'cmi.core.lesson_status': 'completed' }, { 'cmi.completion_status': 'completed', 'cmi.success_status': 'unknown' }],
    [{ completed: true, passed: true, score: { raw: 29, min: 0, max: 35 } }, { 'cmi.core.lesson_status': 'passed', 'cmi.core.score.raw': '29' }, { 'cmi.success_status': 'passed', 'cmi.score.scaled': '0.8286' }],
    [{ completed: true, passed: false, score: { raw: 10, min: 0, max: 35 } }, { 'cmi.core.lesson_status': 'failed' }, { 'cmi.completion_status': 'completed', 'cmi.success_status': 'failed' }],
    [{ completed: false, passed: true }, { 'cmi.core.lesson_status': 'passed' }, { 'cmi.completion_status': 'incomplete', 'cmi.success_status': 'passed' }],
  ];
  for (const [o, e12, e2004] of cases) {
    it(`${JSON.stringify(o)} — LMS simulé = table`, () => {
      for (const [std, exp] of [['scorm12', e12], ['scorm2004', e2004]] as const) {
        const { s, sim } = session(std);
        expect(s.initialize()).toBe(true);
        expect(s.report(o)).toBe(true);
        s.terminate(false);
        for (const [k, v] of Object.entries(exp)) expect(sim.data[k]).toBe(v);
        const mapped = Object.fromEntries(mapOutcome(std, o));
        for (const [k, v] of Object.entries(mapped)) expect(sim.data[k]).toBe(v);
        expect(sim.outOfSequence).toEqual([]);
      }
    });
  }
  it("statut choisi par l'auteur en SCORM 1.2 (réussi ⇒ « completed », échec ⇒ « incomplete »)", () => {
    expect(mapOutcome('scorm12', { completed: true, passed: true }, { onPass12: 'completed', onFail12: 'incomplete' })[0][1]).toBe('completed');
    expect(mapOutcome('scorm12', { completed: true, passed: false }, { onPass12: 'completed', onFail12: 'incomplete' })[0][1]).toBe('incomplete');
  });
});

describe('séquence des appels (M-4) et temps de session', () => {
  it('aucun appel après Terminate', () => {
    for (const std of ['scorm12', 'scorm2004'] as const) {
      const { s, sim } = session(std);
      s.initialize(); s.terminate(true);
      expect(s.get('cmi.location')).toBe('');
      expect(s.set('cmi.suspend_data', 'x')).toBe(false);
      s.commit();
      expect(sim.outOfSequence).toEqual([]);
      expect(sim.log[sim.log.length - 1].call).toMatch(/Finish|Terminate/);
    }
  });
  it('formats de durée conformes', () => {
    expect(formatTime12(3723450)).toBe('0001:02:03.45');
    expect(formatTime2004(3723450)).toBe('PT1H2M3.45S');
    expect(formatTime2004(5000)).toBe('PT0H0M5S');
  });
  it('le LMS simulé signale un appel hors séquence', () => {
    const sim = new SimulatedLms('scorm2004'); const api = sim.api();
    api.GetValue('cmi.location'); api.Initialize(''); api.Terminate(''); api.GetValue('cmi.location');
    expect(sim.outOfSequence.map(l => l.error)).toEqual(['122', '123']);
  });
  it('valeurs refusées par le modèle de données', () => {
    const sim = new SimulatedLms('scorm12'); const api = sim.api(); api.LMSInitialize('');
    expect(api.LMSSetValue('cmi.core.lesson_status', 'fini')).toBe('false');
    expect(api.LMSGetLastError()).toBe('405');
    expect(api.LMSSetValue('cmi.core.student_id', 'x')).toBe('false');
    expect(api.LMSGetLastError()).toBe('403');
    expect(api.LMSSetValue('cmi.suspend_data', 'x'.repeat(4097))).toBe('false');
  });
});

describe('I-26 état de reprise compressé et budget', () => {
  const big = (): ResumeState => ({
    v: 'v1', s: 's300', k: 2, seq: 7,
    seen: Array.from({ length: 300 }, (_, i) => `s${1000 + i}`),
    memo: Array.from({ length: 300 }, (_, i) => [`s${1000 + i}`, i % 5, Array.from({ length: 6 }, (_, j) => `seq-${i}-${j}-${Math.random().toString(36).slice(2)}`)] as [string, number, string[]]),
  });
  it('aller-retour deflate-raw + base64url', async () => {
    const st: ResumeState = { v: 'v1', s: 's257', k: 3, seen: ['s256', 's257'], memo: [['s257', 3, ['t1']]], seq: 1 };
    const enc = await encodeState(st);
    expect(enc.startsWith('d1.')).toBe(true);
    expect(enc).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(await decodeState(enc)).toEqual(st);
    expect(await decodeState('n’importe quoi')).toBeNull();
  });
  it('SCORM 1.2 : 4 096 caractères tenus, position toujours conservée', async () => {
    const st = big();
    const r = await encodeWithinBudget(st, SUSPEND_LIMIT.scorm12);
    expect(r.data.length).toBeLessThanOrEqual(4096);
    expect(r.dropped).toBeGreaterThan(0);
    const back = (await decodeState(r.data))!;
    expect(back.s).toBe('s300'); expect(back.k).toBe(2);
  });
});

describe('T-11 reprise après perte de la plateforme', () => {
  it('clé locale liée à l’apprenant, état non transmis rejoué sans écraser un état plus récent', () => {
    const storage = new MemStorage();
    const simA = new SimulatedLms('scorm12', { learnerId: 'alice' });
    const a = new ScormSession(simA.api() as never, { standard: 'scorm12', projectId: 'p1', structureVersion: 'v1', storage });
    a.initialize();
    expect(a.localKey()).toBe('eapsilon:p1:v1:alice');
    // perte de liaison : l'API lève une exception
    (simA as unknown as { setValue: unknown }).setValue = () => { throw new Error('réseau'); };
    expect(a.saveProgress('s9', 'd1.xyz')).toBe(false);
    expect(a.pendingLocal()).toBe('d1.xyz');
    const simB = new SimulatedLms('scorm12', { learnerId: 'bob' });
    const b = new ScormSession(simB.api() as never, { standard: 'scorm12', projectId: 'p1', structureVersion: 'v1', storage });
    b.initialize();
    expect(b.pendingLocal()).toBeNull(); // jamais l'état d'un autre apprenant
    expect(pickNewest({ seq: 9 }, { seq: 4 })!.seq).toBe(9);
    expect(pickNewest({ seq: 3 }, { seq: 4 })!.seq).toBe(4);
  });
});

describe('découverte de l’API', () => {
  it('fenêtres parentes puis opener', () => {
    const top = { API_1484_11: { x: 1 } } as unknown as Window & Record<string, unknown>;
    (top as unknown as { parent: unknown }).parent = top;
    const mid = { parent: top } as unknown as Window;
    const child = { parent: mid, opener: null } as unknown as Window;
    expect(findApi(child, 'scorm2004')).toEqual({ x: 1 });
    expect(findApi(child, 'scorm12')).toBeNull();
    const popup = { parent: null, opener: top } as unknown as Window;
    (popup as unknown as { parent: unknown }).parent = popup;
    expect(findApi(popup, 'scorm2004')).toEqual({ x: 1 });
  });
});

describe('F-209 reprise simulée (fermeture puis réouverture)', () => {
  it('entry = resume et données de reprise restituées', () => {
    const sim1 = new SimulatedLms('scorm2004');
    const s1 = new ScormSession(sim1.api() as never, { standard: 'scorm2004', projectId: 'p', structureVersion: 'v' });
    s1.initialize(); s1.saveProgress('s257', 'd1.abc'); s1.terminate(true);
    const sim2 = new SimulatedLms('scorm2004', { from: sim1.snapshot() });
    const s2 = new ScormSession(sim2.api() as never, { standard: 'scorm2004', projectId: 'p', structureVersion: 'v' });
    s2.initialize();
    expect(s2.entryIsResume()).toBe(true);
    expect(s2.location()).toBe('s257'); expect(s2.suspendData()).toBe('d1.abc');
    expect(sim2.exportLog().split('\n')[0]).toContain('appel');
  });
});
