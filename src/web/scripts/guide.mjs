// Guide de l'utilisateur : `aide/guide.md` est la seule source, pour la fenêtre Aide, le PDF et la page du dépôt.
import { readFileSync } from 'fs';
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
export const slug = s => s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Sous-ensemble de Markdown employé par le guide ; toute autre syntaxe reste du texte, visible à la relecture. */
export function readGuide(file, images) {
  const blocks = readFileSync(file, 'utf8').trim().split(/\n{2,}/), toc = [], out = []; let title = '', open = false;
  for (const b of blocks) {
    const l = b.split('\n'); let m;
    if ((m = /^# (.+)$/.exec(b))) title = m[1];
    else if ((m = /^(##|###) (.+)$/.exec(b))) { const level = m[1].length, id = slug(m[2]); if (level === 2 || open) out.push('</section>'); if (level === 2) open = false; out.push(`<section class="g${level}" aria-labelledby="${id}"><h${level} id="${id}">${inline(m[2])}</h${level}>`); toc.push({ level, id, text: m[2] }); open = true; }
    else if ((m = /^!\[(.+)\]\((.+)\)$/.exec(b))) out.push(`<figure><img src="${images}${m[2]}" alt="${esc(m[1])}" loading="lazy"></figure>`);
    else if (l[0].startsWith('|')) { const row = (r, t) => '<tr>' + r.slice(1, -1).split('|').map(c => `<${t}>${inline(c.trim())}</${t}>`).join('') + '</tr>'; out.push(`<table><thead>${row(l[0], 'th')}</thead><tbody>${l.slice(2).map(r => row(r, 'td')).join('')}</tbody></table>`); }
    else if (/^- /.test(l[0])) out.push('<ul>' + l.map(x => `<li>${inline(x.slice(2))}</li>`).join('') + '</ul>');
    else if (/^\d+\. /.test(l[0])) out.push('<ol>' + l.map(x => `<li>${inline(x.replace(/^\d+\. /, ''))}</li>`).join('') + '</ol>');
    else out.push(`<p>${inline(l.join(' '))}</p>`);
  }
  // l'introduction précède la première partie : aucune section à fermer avant elle
  let html = out.join('\n').replace('</section>\n', ''); const opened = (html.match(/<section/g) ?? []).length, closed = (html.match(/<\/section>/g) ?? []).length; html += '</section>'.repeat(opened - closed);
  return { title, toc, html };
}
