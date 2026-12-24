// Texte enrichi léger : **gras**, *italique*, [texte](adresse), listes « - », sauts de ligne. Construit en nœuds, jamais en HTML.
/** Champs du formulaire repris dans un texte : {{nom du champ}} (F-079). */
export const fill = (s: string, vars: Record<string, string> = {}) => s.replace(/\{\{([^}]+)\}\}/g, (m, k) => vars[k.trim().toLowerCase()] ?? m);
export function rich(host: HTMLElement, src: string, vars: Record<string, string> = {}) {
  src = fill(src, vars);
  let ul: HTMLElement | null = null, p: HTMLElement | null = null;
  for (const line of src.split(/\r?\n/)) {
    const li = /^\s*[-•]\s+(.*)$/.exec(line);
    if (li) { p = null; if (!ul) host.appendChild(ul = document.createElement('ul')); const x = document.createElement('li'); inline(x, li[1]); ul.appendChild(x); continue; }
    ul = null; if (!line.trim()) { p = null; continue; }
    if (p) p.appendChild(document.createElement('br')); else host.appendChild(p = document.createElement('p'));
    inline(p, line);
  }
  return host;
}
import { math } from './math';
export function inline(host: HTMLElement, s: string) {
  let last = 0;
  for (const m of s.matchAll(/\*\*(.+?)\*\*|\*(\S(?:.*?\S)?)\*|\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)|\$(?=\S)([^$\n]*?\S)\$(?!\d)/g)) {
    if (m[5]) { host.append(s.slice(last, m.index)); last = m.index! + m[0].length; host.appendChild(math(m[5])); continue; }
    host.append(s.slice(last, m.index)); last = m.index! + m[0].length;
    const e = document.createElement(m[1] ? 'strong' : m[2] ? 'em' : 'a'); e.textContent = m[1] ?? m[2] ?? m[3];
    if (m[4]) { (e as HTMLAnchorElement).href = m[4]; (e as HTMLAnchorElement).target = '_blank'; (e as HTMLAnchorElement).rel = 'noopener'; }
    host.appendChild(e);
  }
  host.append(s.slice(last)); return host;
}
