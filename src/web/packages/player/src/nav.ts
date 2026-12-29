// Règles de navigation (pures, testées) : diapositives masquées (F-051), destinations (F-055), verrouillage (F-054),
// types de navigation (F-131, I-27), diapositives vues, achèvement (F-145).
import type { NavTarget, PlayerConfig } from './config';

export type NavVia = 'next' | 'prev' | 'outline' | 'progress' | 'keyboard' | 'link' | 'advance' | 'resume';
export type Refusal = 'locked' | 'notSeen' | 'currentNotSeen' | 'disabled' | 'outOfRange' | 'quiz';
export interface NavSlide { key: string; hidden: boolean }

export class NavModel {
  readonly seen = new Set<string>();
  readonly history: number[] = [];
  current = -1;
  /** fin de la diapositive courante atteinte (étapes parcourues et chronologie terminée) */
  currentEnded = false;

  /** Condition du quiz attaché remplie ? (F-058) — renseigné par la coquille */
  gateOpen: (key: string) => boolean = () => true;

  /** Parcours scénarisé : l'ordre des diapositives ne compte plus. `trail` : chemin suivi (le retour le remonte) ; `grant` : destination que le parcours vient d'ouvrir. */
  path: { peek(key: string): string | null } | null = null;
  trail: string[] = []; grant = -1;

  constructor(readonly slides: NavSlide[], readonly cfg: PlayerConfig) {}
  /** Un quiz conditionnel non satisfait se trouve-t-il avant la destination ? */
  private gated(target: number): boolean {
    if (this.path) { const s = this.slides[this.current], c = s && this.settings(this.current).content; return !!c && c.gate !== 'none' && !this.gateOpen(s.key) && target !== this.grant && !this.known(target); }
    for (let j = 0; j < target; j++) { const c = this.settings(j).content; if (c && c.gate !== 'none' && !this.slides[j].hidden && !this.gateOpen(this.slides[j].key)) return true; }
    return false;
  }

  get visible() { return this.slides.filter(s => !s.hidden); }
  /** Rang parmi les diapositives non masquées (numérotation apprenant unique, jury v3 I-5) ; 0 si masquée. */
  rank(i: number) { const s = this.slides[i]; return s.hidden ? 0 : this.visible.indexOf(s) + 1; }
  indexOf(key: string) { return this.slides.findIndex(s => s.key === key); }
  settings(i: number) { return this.cfg.slides[this.slides[i]?.key] ?? {}; }
  locked(i = this.current) { return !!this.settings(i).locked && !this.currentEnded; }

  private resolve(t: NavTarget | undefined, from: number, dir: 1 | -1): number | null {
    if (t?.kind === 'disabled') return null;
    if (t?.kind === 'slide') { const j = this.indexOf(t.slide); return j >= 0 ? j : this.linear(from, dir); }
    return this.linear(from, dir);
  }
  /** Suivante/précédente non masquée dans l'ordre linéaire. */
  linear(from: number, dir: 1 | -1): number | null {
    for (let j = from + dir; j >= 0 && j < this.slides.length; j += dir) if (!this.slides[j].hidden) return j;
    return null;
  }
  private known(i: number) { const k = this.slides[i].key; return this.seen.has(k) || this.trail.includes(k); }
  nextTarget(i = this.current) { if (this.path) { const k = this.slides[i] && this.path.peek(this.slides[i].key), j = k ? this.indexOf(k) : -1; return j < 0 ? null : j; } return this.resolve(this.settings(i).nav?.next, i, 1); }
  prevTarget(i = this.current) { if (this.path) { const j = this.trail.length ? this.indexOf(this.trail[this.trail.length - 1]) : -1; return j < 0 ? null : j; } return this.resolve(this.settings(i).nav?.prev, i, -1); }

  /** Navigation permise ? (null = oui, sinon motif du refus, annoncé à l'apprenant). */
  check(target: number | null, via: NavVia): Refusal | null {
    if (target === null) return 'disabled';
    if (target < 0 || target >= this.slides.length) return 'outOfRange';
    if (via === 'resume') return null;
    if (target !== this.current && this.gated(target)) return 'quiz';
    const internal = via === 'link' || via === 'advance';
    // F-054 : les moyens du lecteur sont inactifs ; l'avance prévue par la diapositive et ses liens restent actifs.
    if (this.locked() && !internal) return 'locked';
    const key = this.slides[target].key;
    if (this.cfg.navigation === 'free' || this.seen.has(key) || target === this.current) return null;
    if (this.path) return target === this.grant || internal || this.known(target) ? null : 'notSeen';
    const isNext = target === this.nextTarget();
    if (this.cfg.navigation === 'limited') return isNext ? null : 'notSeen';
    // en avant seulement : avancer une fois la diapositive courante vue
    if (isNext) return this.seen.has(this.slides[this.current]?.key) || this.currentEnded ? null : 'currentNotSeen';
    return 'notSeen';
  }

  enter(i: number, via?: NavVia) {
    if (this.path && this.current >= 0 && via !== 'resume' && i !== this.current) { const k = this.slides[this.current].key; if (via === 'prev') this.trail.pop(); else { this.trail.push(k); if (this.trail.length > 60) this.trail.shift(); } }
    this.grant = -1;
    if (this.current >= 0) this.history.push(this.current);
    this.current = i; this.currentEnded = false;
  }
  markEnded() {
    this.currentEnded = true;
    const s = this.slides[this.current]; if (s) this.seen.add(s.key);
  }
  lastViewed(): number | null { return this.history.length ? this.history[this.history.length - 1] : null; }

  seenVisibleCount() { return this.visible.filter(s => this.seen.has(s.key)).length; }

  /** Critère d'achèvement « diapositives vues » (nombre ou pourcentage des non masquées). */
  completed(): boolean {
    const c = this.cfg.completion;
    if (c.kind === 'none') return false;
    const n = this.seenVisibleCount(), total = this.visible.length;
    if (c.count !== undefined) return n >= Math.min(c.count, total);
    return total === 0 || n * 100 >= (c.percent ?? 100) * total;
  }
}
