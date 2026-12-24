// Extraction et traduction des textes des pages de l'application (F-186) : textes, attributs lus et libellés JSON.
const SKIP = /^[\s\d↶↷%.,:—-]*$/;
export function localize(html, dict) {
  const missing = new Set();
  const tr = s => { const k = s.trim(); if (SKIP.test(k)) return s; const v = dict?.[k]; if (dict && v === undefined) { missing.add(k); return s; } return dict ? s.replace(k, v) : s; };
  const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  let out = html.replace(/(<script id="labels"[^>]*>)([\s\S]*?)(<\/script>)/, (_, a, j, b) => a + JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(j)).map(([k, v]) => [k, tr(v)]))) + b);
  out = out.replace(/(<script[\s\S]*?<\/script>)|>([^<]+)(?=<)/g, (m, sc, t) => sc ? sc : `>${tr(t)}`)
    .replace(/(aria-label|placeholder|title)="([^"]+)"/g, (_, a, v) => `${a}="${esc(tr(v))}"`);
  if (dict) out = out.replace('<html lang="fr">', '<html lang="en">');
  return { html: out, missing: [...missing] };
}
