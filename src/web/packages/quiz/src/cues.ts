// Sous-titres des sons et vidéos des quiz et des activités (F-203) : même réglage marche / arrêt que ceux de la narration.
import { capButton, readSound, saveSound } from './cap';
import type { MediaCue } from './types';
let on: boolean | null = null; const boxes = new Set<() => void>();
/** Texte à afficher à cet instant (ms) ; retours à la ligne conservés. */
export const cueAt = (cues: MediaCue[], ms: number) => cues.filter(c => ms >= c.start && ms < c.end).map(c => c.text).join('\n');
/** Affichés d'office : dans une question, rien d'autre à l'écran ne dit ce que le son raconte. L'apprenant peut les couper. */
export function captions(m: HTMLMediaElement, cues: MediaCue[], label: string): HTMLElement[] {
  on ??= readSound().cc ?? true; const box = document.createElement('span'), p = document.createElement('span'), b = document.createElement('button'); box.className = m.tagName === 'AUDIO' ? 'qz-cc is-sound' : 'qz-cc'; box.appendChild(p); b.type = 'button'; b.className = 'qz-ccb'; b.textContent = label; const look = capButton('qz-capset', false); let raf = 0;
  const show = () => { const t = on ? cueAt(cues, m.currentTime * 1000) : ''; if (p.textContent !== t) p.textContent = t; p.hidden = !t; }, tick = () => { show(); raf = !m.paused && !m.ended && b.isConnected ? requestAnimationFrame(tick) : 0; };
  const sync = () => { if (!b.isConnected && b.dataset.was) { boxes.delete(sync); return; } b.setAttribute('aria-pressed', String(on)); box.hidden = !on; look.hidden = !on; show(); };
  m.addEventListener('play', () => { b.dataset.was = '1'; if (!raf) raf = requestAnimationFrame(tick); }); for (const x of ['seeked', 'pause', 'timeupdate']) m.addEventListener(x, show); m.addEventListener('ended', () => { p.hidden = true; p.textContent = ''; });
  b.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); on = !on; b.dataset.was = '1'; saveSound({ cc: on }); for (const f of [...boxes]) f(); });
  boxes.add(sync); sync(); const all = document.createElement('span'); all.className = 'qz-ccs'; all.append(b, look); return [box, all];
}
