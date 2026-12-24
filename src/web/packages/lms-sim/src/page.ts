// Page de la plateforme simulée (F-209) : expose l'API dans la fenêtre parente, charge le module dans un cadre,
// affiche le journal des appels et l'état final ; reprise simulée par fermeture puis réouverture.
import { SimulatedLms, type SimStandard } from './sim';

const q = new URLSearchParams(location.search);
const std = (q.get('std') === 'scorm12' ? 'scorm12' : 'scorm2004') as SimStandard;
const moduleUrl = q.get('module') ?? 'module/index.html';
let sim = new SimulatedLms(std, { learnerId: q.get('learner') ?? undefined });
const w = window as unknown as Record<string, unknown>;

function install() {
  delete w.API; delete w.API_1484_11;
  w[std === 'scorm12' ? 'API' : 'API_1484_11'] = sim.api();
  w.EapsilonSim = { sim, log: () => sim.log, state: () => sim.finalState(), outOfSequence: () => sim.outOfSequence, snapshot: () => sim.snapshot() };
}
const $ = (id: string) => document.getElementById(id)!;
function render() {
  $('sim-norme').textContent = (std === 'scorm12' ? 'SCORM 1.2' : 'SCORM 2004') + ' — session ' + sim.sessions;
  const st = sim.finalState() as Record<string, unknown>;
  const dl = $('sim-etat'); dl.replaceChildren();
  for (const [k, v] of Object.entries(st)) {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v === undefined || v === '' ? '—' : String(v).length > 80 ? String(v).slice(0, 80) + '…' : String(v);
    dl.append(dt, dd);
  }
  const tb = $('sim-log'); tb.replaceChildren();
  for (const l of sim.log) {
    const tr = document.createElement('tr'); if (l.error !== '0' || l.outOfSequence) tr.className = 'is-err';
    for (const c of [String(l.seq), l.call, l.args.join(' = '), l.result, (l.error === '0' ? '' : l.error) + (l.outOfSequence ? ' (hors séquence)' : '')]) {
      const td = document.createElement('td'); td.textContent = c.length > 120 ? c.slice(0, 120) + '…' : c; tr.appendChild(td);
    }
    tb.appendChild(tr);
  }
  const n = sim.outOfSequence.length;
  $('sim-oos').textContent = n ? `${n} appel(s) hors séquence.` : 'Aucun appel hors séquence.';
}
function load() { install(); ($('sim-frame') as HTMLIFrameElement).src = moduleUrl; }

$('sim-close').addEventListener('click', () => { ($('sim-frame') as HTMLIFrameElement).src = 'about:blank'; setTimeout(render, 50); });
$('sim-reopen').addEventListener('click', () => {
  // Fermeture d'abord (le module termine sa session), puis réouverture à partir de l'état enregistré.
  ($('sim-frame') as HTMLIFrameElement).src = 'about:blank';
  setTimeout(() => { sim = new SimulatedLms(std, { from: sim.snapshot() }); load(); render(); }, 100);
});
$('sim-export').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([sim.exportLog()], { type: 'text/tab-separated-values' }));
  a.download = 'journal-plateforme-simulee.tsv'; a.click();
});
setInterval(render, 500);
load(); render();
