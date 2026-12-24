// Sons d'animation, de transition et de bouton (F-018, F-026). Ils accompagnent la diapositive : pause, volume et silence s'appliquent.
export class Effects {
  private on = new Set<HTMLAudioElement>(); private late: { url: string; loop: boolean } | null = null; private vol = 1; muted = false;
  /** `playing` faux : le module n'est pas lancé ; le son de la première transition attend le départ. */
  play(url: string, loop: boolean, playing: boolean) {
    if (!playing) { this.late = { url, loop }; return; } for (const a of [...this.on]) if (a.loop) this.end(a); const a = new Audio(url); a.loop = loop; a.volume = this.vol; a.muted = this.muted; this.on.add(a); a.addEventListener('ended', () => this.on.delete(a)); a.play().catch(() => this.on.delete(a));
  }
  private end(a: HTMLAudioElement) { a.pause(); this.on.delete(a); }
  stop() { this.late = null; for (const a of [...this.on]) this.end(a); }
  pause() { for (const a of this.on) a.pause(); }
  resume() { const l = this.late; this.late = null; for (const a of this.on) a.play().catch(() => undefined); if (l) this.play(l.url, l.loop, true); }
  volume(v: number) { this.vol = v; for (const a of this.on) a.volume = v; }
  mute(m: boolean) { this.muted = m; for (const a of this.on) a.muted = m; }
}
