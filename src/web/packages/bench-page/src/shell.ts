// Point d'entrée du runtime de développement (Dev A) : moteur + rendu + coquille MINIMALE + API de banc.
// La coquille officielle (plan, reprise, commandes, LMS) est `@loriot/player` (Dev B) ; celle-ci sert au
// module d'exemple, à l'aperçu de test et au banc. Même code de moteur dans les trois cas (F-124).
import { Engine, LRT, VirtualClock, type EngineEvent } from '@loriot/engine';
import type { Action, CoursePayload } from '@loriot/model-types';
import { EMU_PER_PX } from '@loriot/model-types';

declare global { interface Window { LRT: typeof LRT; LoriotBench?: unknown; LoriotDev?: unknown } }
{ // tampon posé par lrt/pre.js : données chargées avant le runtime
  const q = (window as unknown as { LRT?: { q?: [string, string][] } }).LRT?.q;
  window.LRT = LRT;
  if (q) for (const [k, j] of q) LRT.put(k, j);
}

const LABELS_FR: Record<string, string> = {
  'media.play': 'Lire le média', 'nav.next': 'Suivant', 'nav.prev': 'Précédent',
  'slide.announce': 'Diapositive {n} sur {total} : {title}', 'end': 'Fin du module',
};

function qs(name: string): string | null { return new URLSearchParams(location.search).get(name); }
function frame(): Promise<void> { return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))); }

async function start() {
  const benchToken = qs('bench');
  const mount = document.getElementById('lrt-root');
  if (!mount) return;
  const stage = document.createElement('div'); stage.className = 'lrt-stage'; mount.appendChild(stage);
  const live = document.createElement('div'); live.className = 'lrt-sr'; live.setAttribute('aria-live', 'polite'); mount.appendChild(live);
  const virtual = !!benchToken;
  const events: (EngineEvent & { at?: number })[] = [];
  const engine = new Engine(stage, {
    assetUrl: id => assets[id] ?? id, labels: { ...LABELS_FR, ...(virtual ? { __virtual: '1' } : {}) },
    clock: virtual ? new VirtualClock() : undefined,
  });
  let assets: Record<string, string> = {};
  const course = await engine.course();
  const W = course.slideSize.cx / EMU_PER_PX, H = course.slideSize.cy / EMU_PER_PX;
  stage.style.width = `${W}px`; stage.style.height = `${H}px`;
  document.title = `${course.title} — ${course.product}`;
  document.documentElement.lang = course.lang;
  const fit = () => {
    if (virtual || document.body.dataset.size === 'origin') { stage.style.transform = ''; return; }
    const k = Math.min(window.innerWidth / W, window.innerHeight / H);
    stage.style.transform = `scale(${+k.toFixed(5)})`;
  };
  window.addEventListener('resize', fit); fit();

  const visible = course.slides.filter(s => !s.hidden);
  let index = 0; const history: string[] = [];
  const memo = new Map<string, { step: number; triggers: string[] }>();
  const announce = (i: number) => { const s = course.slides[i]; live.textContent = LABELS_FR['slide.announce'].replace('{n}', String(visible.indexOf(s) + 1)).replace('{total}', String(visible.length)).replace('{title}', s.title); };

  async function show(i: number, how: { transition: boolean; restore?: boolean }) {
    const prev = engine.current; if (prev) memo.set(course.slides[index].key, prev.state());
    index = i; history.push(course.slides[i].key);
    const p = await loadWithAssets(course, i, how.transition);
    const m = memo.get(course.slides[i].key);
    if (how.restore && m) p.restore(m.step, m.triggers);
    announce(i);
    if (!virtual) engine.play();
    return p;
  }
  async function loadWithAssets(c: CoursePayload, i: number, transition: boolean) {
    const key = c.slides[i].key;
    const payload = await LRT.get<{ assets: Record<string, string> }>(`s/${key}`);
    assets = { ...assets, ...payload.assets };
    return engine.load(key, { transition });
  }
  const nextSlide = (dir: 1 | -1) => {
    let j = index + dir; while (j >= 0 && j < course.slides.length && course.slides[j].hidden) j += dir;
    if (j < 0 || j >= course.slides.length) { if (dir > 0) live.textContent = LABELS_FR.end; return; }
    void show(j, { transition: dir > 0, restore: dir < 0 });
  };
  const doAction = (a: Action) => {
    const find = (k: string) => course.slides.findIndex(s => s.key === k);
    switch (a.kind) {
      case 'slide': { const j = find(a.slide); if (j >= 0) void show(j, { transition: true, restore: true }); break; }
      case 'next': nextSlide(1); break; case 'prev': nextSlide(-1); break;
      case 'first': void show(0, { transition: true }); break; case 'last': void show(course.slides.length - 1, { transition: true }); break;
      case 'lastViewed': { const k = history[history.length - 2]; if (k) void show(find(k), { transition: true, restore: true }); break; }
      case 'endShow': live.textContent = LABELS_FR.end; break;
      default: break;
    }
  };
  engine.on(e => {
    events.push({ ...e, at: engine.current?.time });
    if (e.type === 'slideEnded' && !virtual) nextSlide(1);
  });
  stage.addEventListener('lrt-action', ev => doAction((ev as CustomEvent).detail.action));
  stage.addEventListener('click', ev => {
    if ((ev.target as Element).closest('.is-int, a, button')) return;
    if (!virtual) engine.step(1);
  });
  document.addEventListener('keydown', ev => {
    if (virtual) return;
    const t = ev.target; if (t instanceof Element && t.closest('input, textarea, [contenteditable], button, a, [role=button]')) return;
    if (ev.key === ' ' || ev.key === 'ArrowRight' || ev.key === 'PageDown') { ev.preventDefault(); engine.step(1); }
    if (ev.key === 'ArrowLeft' || ev.key === 'PageUp') { ev.preventDefault(); if (!engine.step(-1)) nextSlide(-1); }
  });

  const startAt = Math.max(0, course.slides.findIndex(s => s.key === qs('slide')));
  await show(startAt, { transition: false });
  if (benchToken) {
    // API de banc (IF-4 §4.5) : présente seulement avec ?bench=<jeton>
    window.LoriotBench = {
      token: benchToken,
      async loadCase(slideKey: string, opts: { transition?: boolean } = {}) {
        const j = course.slides.findIndex(s => s.key === slideKey); if (j < 0) throw new Error(`cas inconnu ${slideKey}`);
        index = j; await loadWithAssets(course, j, !!opts.transition); events.length = 0; await frame(); return engine.current!.stepCount;
      },
      async seek(ms: number) { engine.seek(ms); await frame(); return engine.current!.time; },
      async step(n: number) { for (let i = 0; i < Math.abs(n); i++) engine.step(n > 0 ? 1 : -1); await frame(); return engine.current!.step; },
      async trigger(objectId: string) { const r = engine.current!.trigger(objectId); await frame(); return r; },
      state() { const p = engine.current!; return { slide: course.slides[index].key, ...p.state(), steps: p.stepCount, diagnostics: p.diagnostics, events: events.slice() }; },
      versions() { return { userAgent: navigator.userAgent, runtime: document.querySelector<HTMLScriptElement>('script[data-lrt]')?.src.split('/').pop() }; },
    };
  }
  window.LoriotDev = { time: () => engine.current?.time ?? 0, events: () => events.slice() };
  (document.body as HTMLElement).dataset.ready = '1';
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => void start()); else void start();
