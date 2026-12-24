// Page « Publier » (l1d / l1d2) : destination, contrôle avant publication (F-208), publication, actions après (F-150).
import { el, onMessage, send } from './bridge';

const L = JSON.parse(document.getElementById('labels')!.textContent!) as Record<string, string>;
const $ = (id: string) => document.getElementById(id)!;
let target = 'none'; let confirmNonEmpty = false;

function params(type: string) {
  return { type, target, title: ($('title') as HTMLInputElement).value || undefined, outputDir: ($('out') as HTMLInputElement).value || undefined, confirmNonEmpty };
}
function say(t: string) { $('status').replaceChildren(el('p', { class: 'notice' }, t)); }

interface Issue { severity: string; code: string; slide?: string; n?: number; object?: string; message: string; in?: string }
function showIssues(list: Issue[]) {
  const ul = $('issues'); ul.replaceChildren(); $('issues-box').hidden = false; document.querySelector('main')!.scrollTop = 0;
  if (!list.length) { ul.appendChild(el('li', { class: 'info' }, L.none)); return; }
  for (const i of list) {
    const li = el('li', { class: i.severity });
    li.append(el('strong', {}, L[i.severity] + ' : '), document.createTextNode(i.in ? `${i.in}, ${L.slideAt.replace('{s}', String(i.n)).toLowerCase()} — ${i.message}` : i.message));
    if (i.slide) {
      const b = el('button', { type: 'button' }, L.slideAt.replace('{s}', i.n ? String(i.n) : i.slide));
      b.addEventListener('click', () => send({ type: 'goto', slide: i.slide, object: i.object }));
      li.append(' ', b);
    }
    ul.appendChild(li);
  }
}

interface Version { file: string; short: string; name: string; title: string; on: boolean; problem?: string }
/** Langues du module (F-156) : la présentation ouverte, puis ses traductions et les présentations ajoutées. */
function showVersions(main: string, list: Version[]) {
  $('mainlang').textContent = main; const ul = $('versions'), had = (document.activeElement as HTMLElement | null)?.dataset.file; ul.replaceChildren();
  if (!list.length) ul.appendChild(el('li', { class: 'muted' }, L['v.none']));
  for (const v of list) {
    const li = el('li'), lb = el('label', { class: 'ver' }), c = el('input', { type: 'checkbox' }) as HTMLInputElement; c.dataset.file = v.file; c.checked = v.on; c.disabled = !!v.problem && !v.on;
    c.addEventListener('change', () => send({ type: 'version', file: v.file, on: c.checked })); lb.append(c, el('span', {}, `${v.name} — ${v.short}`)); li.appendChild(lb); if (v.problem) li.appendChild(el('p', { class: 'muted' }, L['v.' + v.problem])); ul.appendChild(li); if (had === v.file) c.focus();
  }
}
interface Protect { password: boolean; from?: string; until?: string; domains: string[]; bad?: string[]; order?: boolean; mark?: { name: string; pos: string; opacity: number; alt: string; link: string } }
const val = (id: string) => ($(id) as HTMLInputElement).value;
function showProtect(p: Protect) {
  const set = (id: string, v: string) => { const e = $(id) as HTMLInputElement; if (document.activeElement !== e) e.value = v; };
  $('pw-state').textContent = p.password ? L['pw.on'] : L['pw.off']; $('pw-off').hidden = !p.password; set('p-from', p.from ?? ''); set('p-until', p.until ?? ''); if (!p.bad?.length) set('p-dom', p.domains.join(', ')); if (p.bad?.length) say(L['p.domain'].replace('{s}', p.bad.join(', '))); else if (p.order) say(L['p.order']);
  const m = p.mark; $('m-name').textContent = m ? L['m.on'].replace('{s}', m.name) : L['m.none']; $('m-off').hidden = !m; $('m-set').hidden = !m; if (m) { set('m-pos', m.pos); set('m-op', String(m.opacity)); set('m-alt', m.alt); set('m-link', m.link); }
}
$('pw-see').addEventListener('change', () => { ($('pw') as HTMLInputElement).type = ($('pw-see') as HTMLInputElement).checked ? 'text' : 'password'; });
const savePw = () => { if (val('pw').length < 8) { say(L['pw.short']); $('pw').focus(); return false; } send({ type: 'password', value: val('pw') }); ($('pw') as HTMLInputElement).value = ''; return true; };
$('pw-set').addEventListener('click', () => savePw());
$('pw-off').addEventListener('click', () => { send({ type: 'password', value: '' }); $('pw').focus(); });
for (const id of ['p-from', 'p-until', 'p-dom', 'm-pos', 'm-op', 'm-alt', 'm-link']) $(id).addEventListener('change', () => send({ type: 'protect', from: val('p-from'), until: val('p-until'), domains: val('p-dom'), ...($('m-set').hidden ? {} : { pos: val('m-pos'), opacity: Number(val('m-op')), alt: val('m-alt'), link: val('m-link') }) }));
$('m-pick').addEventListener('click', () => send({ type: 'pickMark' })); $('m-off').addEventListener('click', () => { send({ type: 'protect', removeMark: true, from: val('p-from'), until: val('p-until'), domains: val('p-dom') }); $('m-pick').focus(); });

$('addversion').addEventListener('click', () => send({ type: 'addVersion' }));

document.querySelectorAll<HTMLButtonElement>('#targets [role=radio]').forEach(b => b.addEventListener('click', () => {
  target = b.dataset.target!;
  document.querySelectorAll<HTMLButtonElement>('#targets [role=radio]').forEach(x => { x.setAttribute('aria-checked', String(x === b)); x.tabIndex = x === b ? 0 : -1; });
  ($('scorm12-note') as HTMLElement).hidden = target !== 'scorm12';
  ($('xapi-note') as HTMLElement).hidden = target !== 'xapi' && target !== 'cmi5';
}));
$('check').addEventListener('click', () => send(params('check')));
// Un mot de passe saisi mais pas encore enregistré ne doit jamais donner un module ouvert à tous.
$('publish').addEventListener('click', () => { if (val('pw') && !savePw()) return; send(params('publish')); });
for (const id of ['open-folder', 'launch', 'zip', 'sim']) $(id).addEventListener('click', () => send({ type: 'after', action: id }));

onMessage(m => {
  switch (m.type) {
    case 'issues': showIssues(m.issues as Issue[]); say(m.canPublish ? L.ready : L.blocked); if (!(m.issues as Issue[]).length) say(L.none); break;
    case 'protection': showProtect(m as unknown as Protect); break;
    case 'versions': showVersions(String(m.main), m.list as Version[]); break;
    case 'progress': say(L.publishing); break;
    case 'done': {
      showIssues(m.issues as Issue[]);
      say(L.done.replace('{s}', (Number(m.ms) / 1000).toFixed(1).replace('.', ',')).replace('{mb}', (Number(m.bytes) / 1048576).toFixed(1).replace('.', ','))
        .replace('{w}', String(m.written)).replace('{u}', String(m.unchanged)));
      ($('result-actions') as HTMLElement).hidden = false;
      ($('sim') as HTMLElement).hidden = !m.canSim; ($('zip') as HTMLElement).hidden = !m.canZip; // un paquet SCORM est déjà un ZIP (jury M-6)
      confirmNonEmpty = false; break;
    }
    case 'refused': say(m.code === 'version' ? String(m.detail) : L['refused.' + m.code] ?? String(m.code)); if (m.code === 'targetNotEmpty') confirmNonEmpty = true; break;
    case 'notice': say(String(m.text)); break;
    case 'cancelled': say(L.cancelled); break;
    case 'init': ($('title') as HTMLInputElement).value = String(m.title ?? ''); ($('out') as HTMLInputElement).value = String(m.outputDir ?? ''); break;
  }
});
send({ type: 'ready' });
