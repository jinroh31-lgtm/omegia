// Recherche du plan (I-32) : index construit à la publication (data/search.js), normalisation NFD sans diacritiques,
// casse ignorée ; notes indexées sur option de l'auteur.
export interface SearchIndex { format: 'loriot.search'; version: 1; entries: { key: string; title: string; text: string; notes?: string }[] }

export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function search(idx: SearchIndex, query: string): { key: string; where: 'title' | 'text' | 'notes' }[] {
  const q = normalize(query); if (!q) return [];
  const res: { key: string; where: 'title' | 'text' | 'notes' }[] = [];
  for (const e of idx.entries) {
    if (normalize(e.title).includes(q)) res.push({ key: e.key, where: 'title' });
    else if (e.text.includes(q)) res.push({ key: e.key, where: 'text' });
    else if (e.notes?.includes(q)) res.push({ key: e.key, where: 'notes' });
  }
  return res;
}

/** Découpe un titre pour mettre le terme trouvé en évidence (comparaison sans accents). */
export function highlight(title: string, query: string): [string, boolean][] {
  const q = normalize(query); if (!q) return [[title, false]];
  const n = title.normalize('NFD');
  const map: number[] = []; let flat = '';
  for (let i = 0; i < n.length; i++) { if (/[\u0300-\u036f]/.test(n[i])) continue; map.push(i); flat += n[i].toLowerCase(); }
  const at = flat.indexOf(q); if (at < 0) return [[title, false]];
  const a = map[at], b = at + q.length < map.length ? map[at + q.length] : n.length;
  return ([[n.slice(0, a).normalize('NFC'), false], [n.slice(a, b).normalize('NFC'), true], [n.slice(b).normalize('NFC'), false]] as [string, boolean][]).filter(p => p[0].length > 0);
}
