// État de reprise (I-26) : format compact versionné, compressé deflate-raw + base64url, budget par norme.
// Dégradation progressive si le budget est dépassé : états des déclencheurs des diapositives les plus anciennes
// abandonnés d'abord ; la position (diapositive, étape) est toujours conservée.

export interface ResumeState {
  /** version de structure du module (republication incompatible ⇒ reprise au début de la diapositive) */
  v: string;
  /** clé de la diapositive courante */
  s: string;
  /** étape atteinte dans la diapositive courante */
  k: number;
  /** diapositives vues (clés) */
  seen: string[];
  /** états mémorisés par diapositive : étape + déclencheurs, dans l'ordre de visite (ancien → récent) */
  memo: [string, number, string[]][];
  /** numéro croissant : règle de non-rejeu (un état plus récent n'est jamais écrasé, jury T-11) */
  seq: number;
  /** variables (L8) et réponses en cours (L3) : réservés, conservés tels quels */
  x?: Record<string, unknown>;
}

const PREFIX_DEFLATE = 'd1.';
const PREFIX_JSON = 'j1.';

export function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromBase64Url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function pipe(data: Uint8Array, stream: { readable: ReadableStream<Uint8Array>; writable: WritableStream<BufferSource> }): Promise<Uint8Array> {
  const w = stream.writable.getWriter();
  void w.write(data as BufferSource); void w.close();
  const chunks: Uint8Array[] = []; const r = stream.readable.getReader();
  for (;;) { const { done, value } = await r.read(); if (done) break; chunks.push(value); }
  const n = chunks.reduce((a, c) => a + c.length, 0); const out = new Uint8Array(n); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

function hasDeflateRaw(): boolean {
  try { new CompressionStream('deflate-raw' as CompressionFormat); return true; } catch { return false; }
}

export async function encodeState(st: ResumeState): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(st));
  if (!hasDeflateRaw()) return PREFIX_JSON + toBase64Url(json);
  return PREFIX_DEFLATE + toBase64Url(await pipe(json, new CompressionStream('deflate-raw' as CompressionFormat)));
}

export async function decodeState(s: string | null | undefined): Promise<ResumeState | null> {
  if (!s) return null;
  try {
    let bytes: Uint8Array;
    if (s.startsWith(PREFIX_DEFLATE)) bytes = await pipe(fromBase64Url(s.slice(3)), new DecompressionStream('deflate-raw' as CompressionFormat));
    else if (s.startsWith(PREFIX_JSON)) bytes = fromBase64Url(s.slice(3));
    else return null;
    const o = JSON.parse(new TextDecoder().decode(bytes)) as ResumeState;
    return typeof o.s === 'string' && typeof o.k === 'number' ? o : null;
  } catch { return null; }
}

/** Encode en respectant un budget de caractères (SCORM 1.2 : 4 096). Renvoie la chaîne et ce qui a été abandonné. */
export async function encodeWithinBudget(st: ResumeState, budget: number): Promise<{ data: string; dropped: number }> {
  const work: ResumeState = JSON.parse(JSON.stringify(st));
  let dropped = 0;
  let data = await encodeState(work);
  // 1) déclencheurs des diapositives les plus anciennes
  while (data.length > budget && work.memo.some(m => m[2].length > 0)) {
    const i = work.memo.findIndex(m => m[2].length > 0);
    work.memo[i][2] = []; dropped++;
    data = await encodeState(work);
  }
  // 2) états mémorisés les plus anciens (hors diapositive courante)
  while (data.length > budget && work.memo.length > 1) {
    const i = work.memo.findIndex(m => m[0] !== work.s);
    if (i < 0) break;
    work.memo.splice(i, 1); dropped++;
    data = await encodeState(work);
  }
  // 3) réponses en cours des quiz (les résultats acquis sont conservés le plus longtemps possible)
  const quiz = work.x?.q as Record<string, { s?: unknown }> | undefined;
  if (quiz) for (const k of Object.keys(quiz).sort((a, b) => Number(a === work.s) - Number(b === work.s))) if (data.length > budget && quiz[k].s) { delete quiz[k].s; dropped++; data = await encodeState(work); }
  // puis les autres variables réservées
  if (data.length > budget && work.x) { delete work.x; dropped++; data = await encodeState(work); }
  // 4) en dernier recours, la liste des vues est réduite à la position (jamais la position elle-même)
  if (data.length > budget) { work.seen = [work.s]; work.memo = []; dropped++; data = await encodeState(work); }
  return { data, dropped };
}
