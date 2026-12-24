// Page « Aperçu » (l1c, F-140) : le module temporaire joué par le même moteur, dans un cadre à la taille de l'appareil.
import { el, onMessage, send } from './bridge';
const L = JSON.parse(document.getElementById('labels')!.textContent!) as Record<string, string>;
const $ = (id: string) => document.getElementById(id)!;
const radios = [...document.querySelectorAll<HTMLButtonElement>('#devices [role=radio]')];
let frame: HTMLIFrameElement | null = null; let w = 1280, h = 800;

function fit() {
  if (!frame) return;
  const r = $('stage').getBoundingClientRect(); const k = Math.min(1, (r.width - 24) / w, (r.height - 24) / h);
  frame.style.width = `${w}px`; frame.style.height = `${h}px`; frame.style.transform = `scale(${Math.max(0.1, k)})`;
}
function load(start?: string) {
  frame = el('iframe', { title: L.frame, class: 'device' }); frame.src = `/module/index.html?t=${Date.now()}`;
  frame.addEventListener('load', () => {
    if (!start) return;
    const t0 = Date.now(); const poll = () => {
      const p = (frame!.contentWindow as unknown as { EapsilonPlayer?: { root: HTMLElement; nav: { indexOf(k: string): number }; go(i: number, v: string): void } }).EapsilonPlayer;
      if (p?.root.dataset.ready === '1') p.go(p.nav.indexOf(start), 'resume'); else if (Date.now() - t0 < 10000) setTimeout(poll, 50);
    }; poll();
  });
  $('stage').replaceChildren(frame); fit();
}
const current = () => (frame?.contentDocument?.querySelector('.lp') as HTMLElement | null)?.dataset.slide;
function device(b: HTMLButtonElement, tell = true) {
  radios.forEach(x => { x.setAttribute('aria-checked', String(x === b)); x.tabIndex = x === b ? 0 : -1; });
  w = Number(b.dataset.w); h = Number(b.dataset.h); fit(); if (tell) send({ type: 'device', device: b.dataset.d });
}
radios.forEach((b, i) => {
  b.addEventListener('click', () => device(b));
  b.addEventListener('keydown', e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); const n = radios[(i + d + radios.length) % radios.length]; n.focus(); device(n); });
});
$('rotate').addEventListener('click', () => { [w, h] = [h, w]; fit(); });
$('replay').addEventListener('click', () => load(current()));
$('refresh').addEventListener('click', () => send({ type: 'refresh', slide: current() }));
$('edit').addEventListener('click', () => send({ type: 'goto', slide: current() }));
$('fidelity').addEventListener('click', () => send({ type: 'open', page: 'fidelity' }));
window.addEventListener('resize', fit);
const say = (t: string) => $('status').replaceChildren(el('p', { class: 'notice' }, t));
onMessage(m => {
  if (m.type === 'converting') say(L.converting);
  else if (m.type === 'stale') say(L.stale);
  else if (m.type === 'error') say(L.error.replace('{e}', String(m.detail)));
  else if (m.type === 'preview') { say(L.ready.replace('{n}', String(m.reconverted))); load(m.start as string | undefined); }
  else if (m.type === 'device') { const b = radios.find(x => x.dataset.d === m.device); if (b) device(b, false); }
});
send({ type: 'ready' });
