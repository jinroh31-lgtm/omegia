// Micros, caméras et haut-parleurs, dits en clair : un nom court, ce que c'est, et ce qu'il faut éviter.
import { el } from './bridge';
export type DevKind = 'audioinput' | 'videoinput' | 'audiooutput';
export interface Dev { id: string; label: string; /** nom court */ name: string; /** ce que c'est */ what: string; /** conseil, si ce choix surprend souvent */ warn: string; rank: number; auto: boolean }
const fr = !document.documentElement.lang.startsWith('en'), T = (a: string, b: string) => (fr ? a : b);

/** Règles d'après le nom donné par Windows ; la première qui convient l'emporte. */
const RULES: [DevKind, RegExp, string, string, number][] = [
  ['videoinput', /\bIR\b|infra/i, T('caméra infrarouge', 'infrared camera'), T('Elle sert à la reconnaissance du visage de Windows : l’image est noire ou grise. Choisissez l’autre caméra.', 'It is used by Windows face sign-in: the picture is black or grey. Choose the other camera.'), 9],
  ['videoinput', /virtual|virtuel|obs|imaging edge|droidcam|snap|manycam|nvidia broadcast|ndi/i, T('caméra fournie par un logiciel', 'camera provided by software'), T('Elle ne montre une image que si son logiciel est ouvert et relié à un appareil.', 'It only shows a picture when its software is open and connected to a device.'), 5],
  ['videoinput', /integrated|int[ée]gr|built-?in|facetime|uvc|webcam/i, T('webcam', 'webcam'), '', 0], ['videoinput', /./, T('caméra', 'camera'), '', 1],
  ['audioinput', /stereo mix|mixage st|what u hear|loopback/i, T('son de l’ordinateur', 'computer sound'), T('Ce n’est pas un micro : il capte ce que joue l’ordinateur, pas votre voix.', 'This is not a microphone: it records what the computer plays, not your voice.'), 9],
  ['audioinput', /noise|virtual|virtuel|voicemeeter|vb-audio|cable|broadcast|obs|sonar|nahimic/i, T('micro filtré par un logiciel', 'microphone filtered by software'), T('Le son passe par un autre logiciel. Si vous n’entendez rien pendant l’essai, choisissez directement le micro.', 'The sound goes through other software. If the test is silent, choose the microphone itself.'), 5],
  ['audioinput', /hands-?free|mains[ -]libres|bluetooth|airpods|buds/i, T('casque sans fil', 'wireless headset'), T('En Bluetooth, la voix a souvent la qualité d’un appel téléphonique. Un micro à fil est meilleur.', 'Over Bluetooth, voices often sound like a phone call. A wired microphone is better.'), 4],
  ['audioinput', /r[ée]seau|array/i, T('micro intégré à l’ordinateur', 'microphone built into the computer'), '', 2], ['audioinput', /casque|headset|jack|externe|external|realtek/i, T('micro branché sur la prise de l’ordinateur', 'microphone plugged into the computer'), '', 1], ['audioinput', /./, T('micro', 'microphone'), '', 0],
  ['audiooutput', /hdmi|displayport|nvidia|amd|intel.*display|display audio/i, T('écran', 'screen'), T('Le son sort par l’écran : vérifiez qu’il a des haut-parleurs.', 'The sound comes out of the screen: check that it has speakers.'), 5], ['audiooutput', /casque|headphone|headset|[ée]couteur|buds|airpods|bluetooth/i, T('casque', 'headphones'), '', 0], ['audiooutput', /./, T('haut-parleurs', 'speakers'), '', 1],
];
/** « Réseau de microphones (Realtek(R) Audio) » → « Réseau de microphones (Realtek) ». */
export function shortName(label: string): string { return label.replace(/^(default|par défaut|communications?)\s*-\s*/i, '').replace(/\((R|TM|C)\)/gi, '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').replace(/\bHigh Definition Audio( Device)?\b|\bAudio( Device)?\b(?=\s*\))/gi, '').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s*\(\)\s*$/, '').replace(/\s{2,}/g, ' ').trim(); }
export function describe(kind: DevKind, d: { deviceId: string; label: string }, auto = false): Dev { const r = RULES.find(x => x[0] === kind && x[1].test(d.label || '-'))!; return { id: d.deviceId, label: d.label, name: shortName(d.label) || r[2], what: r[2], warn: r[3], rank: r[4], auto }; }
/** Chaque appareil une seule fois : Windows répète le sien sous « Par défaut » et « Communications ». */
export function tidy(kind: DevKind, all: { kind: string; deviceId: string; label: string; groupId?: string }[]): Dev[] {
  const l = all.filter(d => d.kind === kind), twin = (d: { deviceId: string; label: string }) => l.find(x => x !== d && !/^(default|communications)$/.test(x.deviceId) && x.label && d.label.endsWith(x.label)), def = l.find(d => d.deviceId === 'default'), chosen = def && twin(def);
  return l.filter(d => !/^(default|communications)$/.test(d.deviceId) || (d.deviceId === 'default' && !twin(d))).map(d => describe(kind, d, d === chosen || d.deviceId === 'default')).sort((a, b) => a.rank - b.rank);
}
export const devices = async (kind: DevKind): Promise<Dev[]> => { try { return tidy(kind, await navigator.mediaDevices.enumerateDevices()); } catch { return []; } };
/** Appareil réellement ouvert, même s'il a été demandé sous le nom « par défaut ». */
export const opened = (l: Dev[], id: string | undefined) => l.find(d => d.id === id) ?? l.find(d => d.auto) ?? l[0];

// ------------------------------------------------------------------ choix gardés d'une fois sur l'autre
const KEY = 'omegia.appareils'; type Kept = Partial<Record<DevKind, { id: string; label: string }>>;
const kept = (): Kept => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Kept; } catch { return {}; } };
export function keep(kind: DevKind, d: Dev | undefined) { try { const k = kept(); if (d) k[kind] = { id: d.id, label: d.label }; else delete k[kind]; localStorage.setItem(KEY, JSON.stringify(k)); } catch { /* sans mémoire */ } }
/** Appareil choisi la dernière fois, s'il est branché (retrouvé par son nom si Windows a changé son numéro). */
export async function last(kind: DevKind): Promise<string> { const k = kept()[kind]; if (!k) return ''; const l = await devices(kind); return (l.find(d => d.id === k.id) ?? l.find(d => d.label && d.label === k.label))?.id ?? ''; }
export const outId = () => kept().audiooutput?.id ?? '';
/** Fait sortir un son par les haut-parleurs choisis ; sans effet s'ils ne sont plus là. */
export async function route(x: HTMLMediaElement | AudioContext): Promise<void> { const id = await last('audiooutput'), s = x as unknown as { setSinkId?: (id: string) => Promise<void> }; if (id && s.setSinkId) await s.setSinkId(id).catch(() => undefined); }

/** Remplit une liste : nom, puis ce que c'est ; l'appareil de Windows est signalé. */
export function options(s: HTMLSelectElement, l: Dev[], cur: string, more: [string, string][] = []) { s.replaceChildren(...l.map(d => el('option', { value: d.id }, `${d.name}${d.what && !d.name.toLowerCase().includes(d.what.toLowerCase()) ? ' — ' + d.what : ''}${d.auto ? T(' (celui de Windows)', ' (Windows default)') : ''}`)), ...more.map(([v, t]) => el('option', { value: v }, t))); s.value = cur; }

// ------------------------------------------------------------------ essai : on parle, puis on s'entend
export interface Trial { stop(): void }
/** Enregistre `ms` du micro ouvert puis le rejoue ; `say` reçoit l'étape, `loud` le niveau en cours (0 à 1). */
export function trial(stream: MediaStream, loud: () => number, say: (t: string, state: 'rec' | 'play' | 'ok' | 'bad') => void, ms = 4000): Trial {
  let over = false, top = 0, a: HTMLAudioElement | null = null, u = ''; const parts: Blob[] = [], r = new MediaRecorder(new MediaStream(stream.getAudioTracks())), t0 = performance.now(), end = () => { window.clearInterval(tm); if (u) URL.revokeObjectURL(u); u = ''; };
  const tm = window.setInterval(() => { top = Math.max(top, loud()); const left = Math.ceil((ms - (performance.now() - t0)) / 1000); if (left > 0) say(T(`Parlez normalement… ${left}`, `Speak normally… ${left}`), 'rec'); else if (r.state !== 'inactive') r.stop(); }, 100);
  r.ondataavailable = e => parts.push(e.data); r.onstop = () => { window.clearInterval(tm); if (over) return; if (top < 0.004) { say(T('Aucun son reçu. Vérifiez que le micro est branché et non coupé, ou choisissez-en un autre.', 'No sound received. Check that the microphone is plugged in and not muted, or choose another one.'), 'bad'); end(); return; }
    u = URL.createObjectURL(new Blob(parts, { type: r.mimeType })); a = new Audio(u); const done = () => { if (!over) say(top < 0.05 ? T('Votre voix est captée, mais faible : rapprochez-vous du micro.', 'Your voice is recorded but faint: move closer to the microphone.') : T('Vous vous êtes entendu ? Le micro et les haut-parleurs sont bien réglés.', 'Did you hear yourself? The microphone and speakers are set up.'), top < 0.05 ? 'bad' : 'ok'); end(); }; a.onended = done; a.onerror = done; say(T('Écoutez…', 'Listen…'), 'play'); void route(a).then(() => a!.play()).catch(done); };
  r.start(); return { stop() { over = true; a?.pause(); if (r.state !== 'inactive') r.stop(); end(); } };
}
/** Son court pour vérifier les haut-parleurs. */
export async function chime() { const c = new AudioContext(); await route(c); const t = c.currentTime + 0.05; for (const [i, f] of [523, 659, 784].entries()) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t + i * 0.16); g.gain.linearRampToValueAtTime(0.2, t + i * 0.16 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.16 + 0.5); o.connect(g).connect(c.destination); o.start(t + i * 0.16); o.stop(t + i * 0.16 + 0.55); } setTimeout(() => void c.close(), 1400); }
/** Liste des sorties de son et bouton d'essai. */
export function speakers(changed: () => void = () => undefined): HTMLElement {
  const w = el('div', { class: 'dv-out' }), id = 'dv-o' + Math.random().toString(36).slice(2, 7), s = el('select', { id }), warn = el('p', { class: 'muted qe-help' }), b = el('button', { type: 'button' }, T('Tester', 'Test')); s.dataset.k = 'out'; b.dataset.k = 'outT'; b.addEventListener('click', () => void chime()); let l: Dev[] = [];
  const show = () => { const d = l.find(x => x.id === s.value); warn.textContent = d?.warn ?? ''; warn.hidden = !warn.textContent; }; s.addEventListener('change', () => { keep('audiooutput', l.find(d => d.id === s.value)); show(); changed(); }); void devices('audiooutput').then(async x => { l = x; const c = (await last('audiooutput')) || opened(l, '')?.id || ''; options(s, l, c, l.length ? [] : [['', T('Sortie de Windows', 'Windows output')]]); if (!l.length) s.value = ''; show(); });
  const r = el('div', { class: 'qe-row' }); r.append(s, b); w.append(el('label', { for: id }, T('Où écouter ?', 'Where to listen?')), r, warn); return w;
}
