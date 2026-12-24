// Panneau des commentaires de la diapositive (F-125), affiché sous elle quand l'auteur le permet.
import type { Paragraph, Run, TextBody } from '@loriot/model-types';
type T = (k: string, a?: Record<string, string | number>) => string;

const runOf = (r: Run, fill: (t: string) => string): Node => { let e: Node = document.createTextNode(fill(r.text)); for (const [on, tag] of [[r.b, 'strong'], [r.i, 'em'], [r.u && r.u !== 'none', 'u']] as const) if (on) { const w = document.createElement(tag); w.appendChild(e); e = w; } return e; };
const kindOf = (p: Paragraph) => (p.bullet?.kind === 'autoNum' ? 'ol' : p.bullet?.kind === 'char' ? 'ul' : '');
/** Paragraphes et listes, sans mise en forme propre : la police et la taille sont celles du lecteur. */
export function notesDom(body: TextBody | undefined, fill: (t: string) => string = t => t): Node[] {
  const out: Node[] = []; let open: { e: HTMLElement; kind: string; level: number }[] = [];
  for (const p of body?.paragraphs ?? []) {
    const kind = kindOf(p), words = p.runs.map(r => runOf(r, fill)), empty = !p.runs.some(r => r.text.trim()); if (empty) { open = []; continue; }
    if (!kind) { open = []; const e = document.createElement('p'); e.append(...words); out.push(e); continue; }
    while (open.length && (open[open.length - 1].level > p.level || (open[open.length - 1].level === p.level && open[open.length - 1].kind !== kind))) open.pop();
    if (!open.length || open[open.length - 1].level < p.level) { const e = document.createElement(kind); if (kind === 'ol' && p.bullet?.startAt) e.setAttribute('start', String(p.bullet.startAt)); const up = open[open.length - 1]?.e.lastElementChild; if (up) up.appendChild(e); else out.push(e); open.push({ e, kind, level: p.level }); }
    const li = document.createElement('li'); li.append(...words); open[open.length - 1].e.appendChild(li);
  }
  return out;
}

export class NotesPanel {
  readonly root = document.createElement('section'); private body = document.createElement('div');
  constructor(private t: T, close: HTMLButtonElement, private fill: (t: string) => string) {
    this.root.className = 'lp-notes'; this.root.id = 'lp-notes'; this.root.hidden = true; this.root.setAttribute('aria-label', t('notes')); this.body.className = 'lp-notes-b'; this.body.tabIndex = 0; this.body.setAttribute('role', 'group'); this.body.setAttribute('aria-label', t('notes')); this.root.append(close, this.body);
    this.root.addEventListener('click', e => e.stopPropagation()); this.root.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close.click(); } });
  }
  set(b: TextBody | undefined) { const l = notesDom(b, this.fill); if (!l.length) { const p = document.createElement('p'); p.className = 'lp-notes-0'; p.textContent = this.t('notes.none'); l.push(p); } this.body.replaceChildren(...l); this.body.scrollTop = 0; }
  focus() { this.body.focus(); }
}
