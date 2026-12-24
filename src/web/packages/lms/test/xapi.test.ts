import { describe, expect, it } from 'vitest';
import { interactionStatement, isoDuration, launchParams, XapiSession } from '../src';

const actor = { objectType: 'Agent', name: 'Alix', account: { homePage: 'https://ex.test', name: 'a1' } };
const search = (o: Record<string, string> = {}) => '?' + new URLSearchParams({ endpoint: 'https://lrs.test/xapi', fetch: 'https://p.test/f', actor: JSON.stringify(actor), registration: 'r-1', activityId: 'https://ex.test/au', ...o });
type S = { verb: { id: string }; result?: { success?: boolean; duration?: string; score?: { scaled: number } }; context: { registration: string; contextActivities?: { category?: { id: string }[] }; extensions?: Record<string, unknown> } };

/** Serveur en mémoire : jeton, état, relevés. */
function server(launch: Record<string, unknown> = {}, down = { on: false }) {
  const docs = new Map<string, string>([['LMS.LaunchData', JSON.stringify({ contextTemplate: { extensions: { 'https://w3id.org/xapi/cmi5/context/extensions/sessionid': 's1' } }, launchMode: 'Normal', moveOn: 'Completed', ...launch })]]), st: S[] = [], calls: string[] = [];
  const http = (async (u: string, i: RequestInit = {}) => {
    const x = new URL(u), m = i.method ?? 'GET', id = x.searchParams.get('stateId') ?? ''; calls.push(m + ' ' + x.pathname);
    if (down.on) throw new TypeError('réseau'); if (x.pathname === '/f') return new Response('{"auth-token":"abc"}');
    expect((i.headers as Record<string, string>).Authorization).toBe('Basic abc');
    if (x.pathname.endsWith('/state')) { if (m === 'POST') { docs.set(id, i.body as string); return new Response(null, { status: 204 }); } return docs.has(id) ? new Response(docs.get(id)) : new Response('', { status: 404 }); }
    if (x.pathname.endsWith('/statements')) { st.push(...(JSON.parse(i.body as string) as S[])); return new Response('[]'); } return new Response('', { status: 404 });
  }) as unknown as typeof fetch;
  return { http, st, calls, docs };
}
const mk = (http: typeof fetch) => new XapiSession({ launch: launchParams(search(), 'cmi5', '')!, projectId: 'p', structureVersion: 'v', title: 'T', lang: 'fr', http });
const wait = () => new Promise(r => setTimeout(r, 20)); const verbs = (l: S[]) => l.map(s => s.verb.id.split('/').pop());
const score = (n: number) => ({ raw: n, min: 0, max: 100 });

describe('cmi5 (F-148)', () => {
  it('paramètres : refus sans adresse, sans jeton ou avec un acteur illisible', () => {
    expect(launchParams('', 'cmi5', '')).toBeNull(); expect(launchParams('?endpoint=javascript:1&actor={}', 'xapi', '')).toBeNull(); expect(launchParams(search({ actor: '{' }), 'cmi5', '')).toBeNull();
    expect(launchParams('?endpoint=https://l.test&actor={"name":["A"],"mbox":["mailto:a@b.c"]}', 'xapi', 'urn:x')).toMatchObject({ endpoint: 'https://l.test/', activityId: 'urn:x', actor: { name: 'A', mbox: 'mailto:a@b.c' } });
  });
  it('déroulé : jeton, données de lancement, ordre des relevés, catégories et durées', async () => {
    const s = server(), x = mk(s.http); expect(await x.initialize()).toBe(true); x.report({ completed: false, passed: true, score: score(90) }); x.report({ completed: true, passed: true, score: score(90) }); x.terminate(); await wait();
    expect(s.calls[0]).toBe('POST /f'); expect(verbs(s.st)).toEqual(['initialized', 'passed', 'completed', 'terminated']);
    for (const t of s.st) { const c = t.context.contextActivities!.category!.map(k => k.id.split('/').pop()), v = t.verb.id.split('/').pop()!; expect(c).toContain('cmi5'); expect(c.includes('moveon')).toBe(v === 'passed' || v === 'completed'); expect(t.context.registration).toBe('r-1'); expect(Object.keys(t.context.extensions!)[0]).toContain('sessionid'); if (v !== 'initialized') expect(t.result!.duration).toMatch(/^PT[\d.]+S$/); }
  });
  it('échec puis réussite dans la même session : seul « réussi » est envoyé', async () => { const s = server(), x = mk(s.http); await x.initialize(); x.report({ completed: true, passed: false, score: score(40) }); x.report({ completed: true, passed: true, score: score(90) }); x.terminate(); await wait(); expect(verbs(s.st)).toEqual(['initialized', 'completed', 'passed', 'terminated']); });
  it('échec sans reprise : envoyé une fois, avant la fin de session', async () => { const s = server(), x = mk(s.http); await x.initialize(); x.report({ completed: true, passed: false, score: score(40) }); x.report({ completed: true, passed: false, score: score(50) }); x.terminate(); x.terminate(); await wait(); expect(verbs(s.st)).toEqual(['initialized', 'completed', 'failed', 'terminated']); expect(s.st[2].result!.score!.scaled).toBe(0.5); });
  it('seconde session : ni « réussi » ni « terminé » répétés, jamais « échoué » après la réussite, reprise relue', async () => {
    const s = server(), a = mk(s.http); await a.initialize(); a.saveProgress('s1', 'ETAT'); a.report({ completed: true, passed: true, score: score(100) }); a.terminate(); await wait(); s.st.length = 0;
    const b = mk(s.http); await b.initialize(); expect([b.suspendData(), b.earned(), b.learnerName()]).toEqual(['ETAT', { completed: true, passed: true, score: 100 }, 'Alix']); b.report({ completed: true, passed: false, score: score(10) }); b.terminate(); await wait(); expect(verbs(s.st)).toEqual(['initialized', 'terminated']);
  });
  it('seuil imposé par la plateforme, repris dans le relevé', async () => { const s = server({ masteryScore: 0.95 }), x = mk(s.http); await x.initialize(); x.report({ completed: true, passed: true, score: score(90) }); x.terminate(); await wait(); expect(verbs(s.st)).toEqual(['initialized', 'completed', 'failed', 'terminated']); expect(s.st[2].context.extensions!['https://w3id.org/xapi/cmi5/context/extensions/masteryscore']).toBe(0.95); });
  it('mode consultation : début et fin seulement', async () => { const s = server({ launchMode: 'Review' }), x = mk(s.http); await x.initialize(); x.report({ completed: true, passed: true, score: score(90) }); x.interactions([{ id: 'q', type: 'choice', response: ['a'], result: 'correct', weighting: 1, latencyMs: 1, description: 'd' }]); x.terminate(); await wait(); expect(verbs(s.st)).toEqual(['initialized', 'terminated']); });
  it('coupure réseau : relevés gardés puis envoyés dans l’ordre', async () => { const d = { on: false }, s = server({}, d), x = mk(s.http); await x.initialize(); await wait(); d.on = true; x.report({ completed: false, passed: true, score: score(90) }); await wait(); d.on = false; x.report({ completed: true, passed: true, score: score(90) }); await wait(); expect(verbs(s.st)).toEqual(['initialized', 'passed', 'completed']); });
  it('questions : réponse, bonne réponse et libellés', () => { const r = interactionStatement({ id: 'q1', type: 'matching', response: [['Été', 'Chaud']], correct: [['Été', 'Chaud'], ['Hiver', 'Froid']], result: 'incorrect', weighting: 1, latencyMs: 1500, description: 'Associez' }, 'urn:a', 'fr'); expect(r.result).toEqual({ response: 'Ete[.]Chaud', duration: 'PT1.5S', success: false }); expect((r.object.definition as { correctResponsesPattern: string[] }).correctResponsesPattern).toEqual(['Ete[.]Chaud[,]Hiver[.]Froid']); expect(isoDuration(2000)).toBe('PT2S'); });
});
