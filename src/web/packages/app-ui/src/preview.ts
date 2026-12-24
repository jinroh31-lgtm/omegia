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
  leave();
  frame = el('iframe', { title: L.frame, class: 'device' }); frame.src = `/module/index.html?t=${Date.now()}`;
  frame.addEventListener('load', () => {
    if (!start) return;
    const t0 = Date.now(); const poll = () => {
      const p = (frame!.contentWindow as unknown as { OmegiaPlayer?: { root: HTMLElement; nav: { indexOf(k: string): number }; go(i: number, v: string): void } }).OmegiaPlayer;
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

// ---------- Image par image (F-210) : dans l'aperçu seulement, le module publié n'en sait rien ----------
interface Player { root: HTMLElement; pause(): void; go(i: number, v: string): Promise<boolean>; nav: { indexOf(k: string): number; current: number }; engine: { hold: boolean; seek(ms: number): void; current: { spread(): { starts: number[]; total: number } } | null } }
const FRAME = 1000 / 60; let scrub: { pl: Player; starts: number[]; total: number; t: number; raf: number } | null = null;
const sec = (ms: number) => (ms / 1000).toFixed(3).replace('.', document.documentElement.lang === 'en' ? '.' : ',');
function put(t: number) { const s = scrub; if (!s) return; s.t = Math.max(0, Math.min(s.total, t)); s.pl.engine.seek(s.t); const at = $('cAt') as HTMLInputElement, v = L.time.replace('{t}', sec(s.t)).replace('{n}', sec(s.total)); at.value = String(Math.round(s.t)); at.setAttribute('aria-valuetext', v); $('cTime').textContent = v; const k = s.starts.filter(x => x <= s.t + 0.01).length; $('cStep').textContent = s.starts.length ? L.at.replace('{k}', String(k)).replace('{n}', String(s.starts.length)) : ''; }
function halt() { if (scrub?.raf) cancelAnimationFrame(scrub.raf); if (scrub) scrub.raf = 0; $('cPlay').textContent = L.play; }
function leave() { halt(); if (scrub) scrub.pl.engine.hold = false; scrub = null; $('cursor').hidden = true; $('slow').setAttribute('aria-pressed', 'false'); if (frame) { frame.style.pointerEvents = ''; frame.inert = false; } }
async function enter() {
  const pl = (frame?.contentWindow as unknown as { OmegiaPlayer?: Player } | null)?.OmegiaPlayer; if (!pl || pl.root.dataset.ready !== '1' || !frame) return; pl.pause(); const i = pl.nav.current; pl.engine.hold = true;
  // la diapositive d'avant est reposée d'abord, pour que la transition soit rejouable elle aussi
  if (i > 0) await pl.go(i - 1, 'resume'); if (!(await pl.go(i, 'resume')) || !pl.engine.current) { pl.engine.hold = false; return; } pl.pause();
  const s = pl.engine.current.spread(); scrub = { pl, ...s, t: 0, raf: 0 }; frame.style.pointerEvents = 'none'; frame.inert = true; $('cursor').hidden = false; $('slow').setAttribute('aria-pressed', 'true'); ($('cAt') as HTMLInputElement).max = String(Math.max(1, Math.ceil(s.total))); if (!s.total) say(L.still); put(0); $('cAt').focus(); fit();
}
$('slow').addEventListener('click', () => { if (scrub) load(current()); else void enter(); });
$('cAt').addEventListener('input', () => { halt(); put(Number(($('cAt') as HTMLInputElement).value)); });
$('cAt').addEventListener('keydown', e => { const d = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 } as Record<string, number>)[e.key]; if (!d || !scrub) return; e.preventDefault(); halt(); put(scrub.t + d * FRAME); });
$('cPrev').addEventListener('click', () => { if (scrub) { halt(); put(scrub.t - FRAME); } }); $('cNext').addEventListener('click', () => { if (scrub) { halt(); put(scrub.t + FRAME); } });
$('cPlay').addEventListener('click', () => {
  const s = scrub; if (!s) return; if (s.raf) { halt(); return; } if (s.t >= s.total) put(0); let last = performance.now(); $('cPlay').textContent = L.pause;
  const tick = () => { if (scrub !== s) return; const now = performance.now(); put(s.t + Math.min(250, now - last) * Number(($('cRate') as HTMLSelectElement).value)); last = now; if (s.t >= s.total) halt(); else s.raf = requestAnimationFrame(tick); }; s.raf = requestAnimationFrame(tick);
});
const say = (t: string) => $('status').replaceChildren(el('p', { class: 'notice' }, t));
onMessage(m => {
  if (m.type === 'converting') say(L.converting);
  else if (m.type === 'stale') say(L.stale);
  else if (m.type === 'error') say(L.error.replace('{e}', String(m.detail)));
  else if (m.type === 'preview') { say(L.ready.replace('{n}', String(m.reconverted))); load(m.start as string | undefined); }
  else if (m.type === 'device') { const b = radios.find(x => x.dataset.d === m.device); if (b) device(b, false); }
});
send({ type: 'ready' });
