/** Place d'un objet, en pourcentage de la diapositive. */
export interface Spot { id: string; role: string; x: number; y: number; w: number; h: number }
/** Ordre visuel : fonds, titre, puis de haut en bas et de gauche à droite, en coupant la diapositive là où elle est vide (rangées d'abord, colonnes ensuite). */
export function visual(l: Spot[]): string[] {
  const back = l.filter(i => i.role !== 'title' && i.w >= 90 && i.h >= 90), title = l.filter(i => i.role === 'title'), rest = l.filter(i => !back.includes(i) && !title.includes(i)); return [...title, ...back, ...cut(rest)].map(i => i.id);
}
function cut(l: Spot[]): Spot[] {
  if (l.length < 2) return l; for (const [p, s] of [['y', 'h'], ['x', 'w']] as const) { const g = bands(l, p, s); if (g.length > 1) return g.flatMap(cut); }
  return [...l].sort((a, b) => a.y - b.y || a.x - b.x);
}
/** Groupes séparés par un vide sur un axe ; un léger chevauchement (1,5 % de la diapositive) ne relie pas deux groupes. */
function bands(l: Spot[], p: 'x' | 'y', s: 'w' | 'h'): Spot[][] {
  const o = [...l].sort((a, b) => a[p] - b[p]), g: Spot[][] = []; let end = -Infinity; for (const i of o) { if (!g.length || i[p] >= end - 1.5) g.push([i]); else g[g.length - 1].push(i); end = Math.max(end, i[p] + i[s]); } return g;
}
