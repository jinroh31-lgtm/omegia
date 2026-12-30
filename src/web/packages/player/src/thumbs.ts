// Miniatures du plan (F-128) : la diapositive elle-même, dessinée en petit quand elle entre dans la vue. Aucune image de plus dans le module.
export interface ThumbSource { /** diapositive inerte, à sa taille d'origine */ still(key: string): Promise<HTMLElement>; width: number; height: number }
const KEEP = 40; // miniatures gardées dessinées ; au-delà, les plus anciennes hors de la vue sont effacées

export class Thumbs {
  private boxes = new Map<string, HTMLElement>(); private drawn: string[] = []; private inView = new Set<string>(); private queue: string[] = []; private busy = false; private gone = false; private eye: IntersectionObserver;
  constructor(private src: ThumbSource, readonly wide: number, root: HTMLElement) {
    this.eye = new IntersectionObserver(l => { for (const e of l) { const k = (e.target as HTMLElement).dataset.key!; if (e.isIntersecting) { this.inView.add(k); this.ask(k); } else this.inView.delete(k); } }, { root, rootMargin: '200px 0px' });
  }
  /** Le cadre d'une diapositive ; `held` : pas encore accessible, le contenu n'est pas montré. */
  box(key: string, held: boolean): HTMLElement {
    let b = this.boxes.get(key);
    if (!b) { b = document.createElement('div'); b.className = 'lp-thumb'; b.dataset.key = key; b.setAttribute('aria-hidden', 'true'); b.inert = true; Object.assign(b.style, { width: `${this.wide}px`, height: `${Math.round((this.wide * this.src.height) / this.src.width)}px` }); this.boxes.set(key, b); this.eye.observe(b); }
    const was = b.classList.contains('is-held'); b.classList.toggle('is-held', held); if (held) { b.replaceChildren(); this.drawn = this.drawn.filter(k => k !== key); } else if (was && this.inView.has(key)) this.ask(key); return b;
  }
  private ask(key: string) { if (this.drawn.includes(key) || this.queue.includes(key) || this.boxes.get(key)!.classList.contains('is-held')) return; this.queue.push(key); void this.run(); }
  private async run() {
    if (this.busy) return; this.busy = true;
    try {
      while (this.queue.length && !this.gone) {
        const key = this.queue.shift()!, b = this.boxes.get(key)!; if (!this.inView.has(key)) continue;
        try { const s = await this.src.still(key); if (this.gone || b.classList.contains('is-held')) continue; s.style.transform = `scale(${this.wide / this.src.width})`; b.replaceChildren(s); this.drawn.push(key); } catch { b.classList.add('is-off'); this.drawn.push(key); }
        while (this.drawn.length > KEEP) { const old = this.drawn.findIndex(k => !this.inView.has(k)); if (old < 0) break; this.boxes.get(this.drawn.splice(old, 1)[0])!.replaceChildren(); }
        await new Promise(r => setTimeout(r)); // une à la fois : la lecture en cours passe d'abord
      }
    } finally { this.busy = false; }
  }
  dispose() { this.gone = true; this.eye.disconnect(); this.boxes.clear(); }
}
