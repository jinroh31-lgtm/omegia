import { describe, expect, it } from 'vitest';
import { aiccParams, AiccSession, readHacp } from '../src';

/** Plateforme HACP en mémoire : garde le dernier groupe reçu et le rend à la réouverture. */
function platform(first = '[Core]\r\nStudent_ID=e1\r\nStudent_Name=Martin, Alix\r\nLesson_Location=\r\nCredit=C\r\nLesson_Status=N, A\r\nScore=\r\nTime=00:00:00\r\n[Core_Lesson]\r\n', down = { on: false }) {
  let data = first; const got: { command: string; data: string; sid: string }[] = [];
  const http = (async (_u: string, i: RequestInit) => {
    if (down.on) throw new TypeError('réseau'); const q = new URLSearchParams(i.body as string), c = q.get('command')!; got.push({ command: c, data: q.get('aicc_data') ?? '', sid: q.get('session_id')! });
    if (q.get('session_id') !== 's1') return new Response('error=3\r\nerror_text=Invalid Session ID\r\n'); if (c === 'PutParam') data = '[Core]\r\nStudent_ID=e1\r\nStudent_Name=Martin, Alix\r\n' + q.get('aicc_data')!.replace('[Core]\r\n', '');
    return new Response(`error=0\r\nerror_text=Successful\r\nversion=4.0\r\n${c === 'GetParam' ? 'aicc_data=' + data : ''}`);
  }) as unknown as typeof fetch; return { http, got };
}
const mk = (http: typeof fetch, sid = 's1', lost = () => {}) => new AiccSession({ launch: { url: 'https://p.test/h', sid }, projectId: 'p', structureVersion: 'v', http, onConnectionLost: lost }), wait = () => new Promise(r => setTimeout(r, 20));

describe('AICC (F-149)', () => {
  it('paramètres : casse libre, adresse sans protocole ou relative, adresses refusées', () => {
    const b = 'https://site.test/m/index.html'; expect(aiccParams('?AICC_URL=https%3A%2F%2Fp.test%2Fh&AICC_SID=x', b)).toEqual({ url: 'https://p.test/h', sid: 'x' }); expect(aiccParams('?aicc_url=p.test/h&aicc_sid=x', b)?.url).toBe('https://p.test/h');
    expect(aiccParams('?aicc_url=/h.php&aicc_sid=x', b)?.url).toBe('https://site.test/h.php'); expect(aiccParams('?aicc_url=javascript:1&aicc_sid=x', b)).toBeNull(); expect(aiccParams('?aicc_url=https://p.test/h', b)).toBeNull();
  });
  it('déroulé : lecture, progression, note, réponses, fermeture ; la réouverture rend tout', async () => {
    const p = platform(), s = mk(p.http); expect(await s.initialize()).toBe(true); expect(s.hasStatus()).toBe(false); expect(s.learnerName()).toBe('Alix Martin'); s.saveProgress('d2', 'AbC-_9==');
    s.interactions([{ id: 'q1', type: 'choice', response: ['Bleu, ciel'], correct: ['Rouge'], result: 'incorrect', weighting: 1, latencyMs: 5000, description: 'Couleur ?' }]); s.report({ completed: true, passed: true, score: { raw: 80, min: 0, max: 100 } }); s.terminate(); await wait();
    expect(p.got.map(x => x.command)).toEqual(['GetParam', 'PutParam', 'PutInteractions', 'PutParam', 'PutParam', 'ExitAU']); expect(p.got[2].data).toContain('"e1"'); expect(p.got[2].data).toContain('"Rouge","Bleu_ciel","wrong","1"'); expect(p.got[4].data).toMatch(/Lesson_Status=passed\r\nScore=80,100,0\r\nTime=\d\d:\d\d:\d\d/);
    const r = mk(p.http); await r.initialize(); expect(r.suspendData()).toBe('AbC-_9=='); expect(r.earned()).toEqual({ completed: true, passed: true, score: 80 }); expect(r.hasStatus()).toBe(true);
  });
  it('session refusée ou coupure : prévenu une fois, état gardé sur place puis effacé', async () => {
    let n = 0; const bad = mk(platform().http, 'zz', () => n++); expect(await bad.initialize()).toBe(false); expect(n).toBe(1);
    const m = new Map<string, string>(), down = { on: false }, p = platform(undefined, down), s = new AiccSession({ launch: { url: 'https://p.test/h', sid: 's1' }, projectId: 'p', structureVersion: 'v', http: p.http, onConnectionLost: () => n++, storage: { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) } });
    await s.initialize(); down.on = true; s.saveProgress('a', 'un'); s.saveProgress('b', 'deux'); await wait(); expect(n).toBe(2); expect(s.pendingLocal()).toBe('deux'); down.on = false; s.saveProgress('c', 'trois'); await wait(); expect(s.pendingLocal()).toBeNull();
  });
  it('lecture : groupes et valeurs sans tenir compte de la casse', () => { expect(readHacp('Error = 0\nAICC_Data=[CORE]\nLesson_Status = P\n[core_lesson]\nabc\n\n')).toEqual({ error: '0', core: { lesson_status: 'P' }, lesson: 'abc' }); });
});
