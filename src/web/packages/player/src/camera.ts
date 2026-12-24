// Intervenant filmé à côté des diapositives (F-036, F-126). La voix reste l'horloge : l'image la suit, et la vidéo est muette.
import { camAt, type Cam, type CameraView } from '@loriot/narration';

const PREF = 'eapsilon:intervenant', MIN = 12, MAX = 50, clamp = (v: number) => Math.max(MIN, Math.min(MAX, Math.round(v)));
export class Camera {
  readonly root = document.createElement('div');
  private v = document.createElement('video'); private grip = document.createElement('div'); private btn?: HTMLButtonElement;
  private cams: Cam[] = []; private view: CameraView = { layout: 'side', size: 26 }; private shown = true; private frame!: HTMLElement; private relayout: () => void = () => undefined; private narrow = false; private sought = -1e9; rate = 1;

  attach(view: CameraView | undefined, frame: HTMLElement, label: (k: string) => string, relayout: () => void) {
    this.view = { ...this.view, ...view }; this.frame = frame; this.relayout = relayout; try { const p = JSON.parse(localStorage.getItem(PREF) ?? '{}') as { size?: number; on?: boolean }; if (p.size) this.view.size = clamp(p.size); this.shown = p.on ?? true; } catch { /* stockage indisponible */ }
    this.root.className = 'lp-cam'; this.root.hidden = true; this.v.muted = true; this.v.playsInline = true; this.v.preload = 'auto'; this.v.disablePictureInPicture = true; this.v.setAttribute('aria-label', label('camera')); this.v.tabIndex = -1;
    const g = this.grip; g.className = 'lp-grip'; g.tabIndex = 0; for (const [k, x] of Object.entries({ role: 'separator', 'aria-orientation': 'vertical', 'aria-label': label('camera.size'), 'aria-valuemin': MIN, 'aria-valuemax': MAX })) g.setAttribute(k, String(x));
    g.addEventListener('keydown', e => { const d = ({ ArrowLeft: 2, ArrowRight: -2 } as Record<string, number>)[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); this.resize(this.view.size + d); });
    g.addEventListener('pointerdown', e => { e.preventDefault(); g.setPointerCapture(e.pointerId); }); g.addEventListener('pointermove', e => { if (!g.hasPointerCapture(e.pointerId)) return; const r = this.frame.getBoundingClientRect(); this.resize(((r.right - e.clientX) / r.width) * 100); });
    this.root.append(g, this.v);
  }
  control(make: (label: string, f: () => void) => HTMLButtonElement, label: (k: string) => string) { const b = (this.btn = make(label('camera.toggle'), () => { this.shown = !this.shown; this.save(); this.update(); })); this.update(); return b; }
  private save() { try { localStorage.setItem(PREF, JSON.stringify({ size: this.view.size, on: this.shown })); } catch { /* idem */ } }
  private resize(v: number) { this.view.size = clamp(v); this.save(); this.relayout(); }
  private get visible() { return this.shown && this.cams.length > 0; }
  private update() { this.btn?.setAttribute('aria-pressed', String(this.shown)); this.root.hidden = !this.visible; if (!this.visible) this.v.pause(); this.relayout(); }
  /** Place voulue par la disposition ; la taille choisie par l'apprenant est conservée. */
  prefer(v: { layout: 'side' | 'corner'; size?: number } | undefined, base: CameraView | undefined) { const b = { layout: 'side' as const, size: 26, ...base, ...v }; this.view.layout = b.layout; let own = false; try { own = !!(JSON.parse(localStorage.getItem(PREF) ?? '{}') as { size?: number }).size; } catch { /* stockage indisponible */ } if (!own) this.view.size = clamp(b.size ?? 26); }
  enter(cams: Cam[] | undefined) { this.cams = cams ?? []; this.update(); }
  /** Largeur prise à droite des diapositives ; 0 en superposition (petit écran ou choix de l'auteur). */
  width(w: number): number {
    if (!this.visible) return 0; this.narrow = w < 700; const side = this.view.layout === 'side' && !this.narrow, px = Math.round((w * (this.narrow ? Math.max(24, Math.min(34, this.view.size)) : this.view.size)) / 100);
    this.root.classList.toggle('is-corner', !side); this.root.style.width = px + 'px'; this.grip.hidden = !side; this.grip.setAttribute('aria-valuenow', String(this.view.size)); return side ? px : 0;
  }
  tick(at: number, playing: boolean, tol = 0.04) {
    if (!this.visible) return; const c = camAt(this.cams, at); if (!c) return; const v = this.v; if (v.getAttribute('src') !== c.src) { v.setAttribute('src', c.src); v.load(); } if (v.readyState < 1) return;
    const t = Math.min(c.t / 1000, Number.isFinite(v.duration) ? Math.max(0, v.duration - 0.02) : Infinity), run = playing && c.run, gap = t - v.currentTime, now = performance.now();
    // Un saut fige l'image le temps du décodage : réservé aux grands écarts et jamais en rafale ; les petits se rattrapent par la vitesse.
    if (run) { if (!v.seeking && Math.abs(gap) > 0.35 && now - this.sought > 900) { this.sought = now; v.currentTime = t + 0.06; } const r = this.rate * (Math.abs(gap) < 0.03 ? 1 : 1 + Math.max(-0.25, Math.min(0.25, gap * 1.5))); if (Math.abs(v.playbackRate - r) > 0.02) v.playbackRate = r; if (v.paused && !v.ended) v.play().catch(() => undefined); }
    else { if (!v.paused) v.pause(); if (!v.seeking && Math.abs(gap) > tol) v.currentTime = t; }
  }
}
