// @loriot/design-core (référence I0, propriété de la Designer) — OKLCH → sRGB et contraste WCAG 2.x.
// Écrit UNE SEULE FOIS (architecture §5.3) : utilisé par build-tokens.ts, puis repris tel quel dans
// src/web/packages/design-core (test de parité), et réutilisé à l'exécution par le vérificateur de
// l'éditeur d'habillage (F-136, L5) et par les tests (comparés à contrastes.json).
// Correspondance de gamut : réduction de chroma selon CSS Color 4 (§13.2), pas d'écrêtage par canal.

export type Rgb = [number, number, number];
type Lab = [number, number, number];

function oklabVersLineaire([L, a, b]: Lab): Rgb {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
function lineaireVersOklab([r, g, b]: Rgb): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const encoder = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const decoder = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const versLab = (L: number, C: number, H: number): Lab => [L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];
const srgbDe = (lab: Lab): Rgb => oklabVersLineaire(lab).map(encoder) as Rgb;
const enGamut = (c: Rgb, eps = 1e-6) => c.every((v) => v >= -eps && v <= 1 + eps);
const ecreter = (c: Rgb): Rgb => c.map((v) => Math.min(1, Math.max(0, v))) as Rgb;
const deltaEOK = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const labDeSrgb = (c: Rgb): Lab => lineaireVersOklab(c.map(decoder) as Rgb);

/** OKLCH (L 0–1, C, H en degrés) → sRGB 0–1, ramené dans le gamut sRGB par réduction de chroma (CSS Color 4). */
export function oklchVersSrgb(L: number, C: number, H: number): Rgb {
  if (L >= 1) return [1, 1, 1];
  if (L <= 0) return [0, 0, 0];
  const origine = srgbDe(versLab(L, C, H));
  if (enGamut(origine)) return ecreter(origine);
  const JND = 0.02, EPS = 0.0001;
  let ecr = ecreter(origine);
  if (deltaEOK(labDeSrgb(ecr), versLab(L, C, H)) < JND) return ecr;
  let min = 0, max = C, minEnGamut = true;
  while (max - min > EPS) {
    const chroma = (min + max) / 2, lab = versLab(L, chroma, H), courant = srgbDe(lab);
    if (minEnGamut && enGamut(courant)) { min = chroma; continue; }
    ecr = ecreter(courant);
    const e = deltaEOK(labDeSrgb(ecr), lab);
    if (e < JND) { if (JND - e < EPS) return ecr; minEnGamut = false; min = chroma; } else max = chroma;
  }
  return ecr;
}

/** sRGB 0–1 arrondi à l'octet (la valeur réellement émise), pour que le contraste porte sur ce qui est affiché. */
export function quantifier(c: Rgb): Rgb { return c.map((v) => Math.round(v * 255) / 255) as Rgb; }
export function versHex(c: Rgb): string { return "#" + c.map((v) => Math.round(v * 255).toString(16).padStart(2, "0").toUpperCase()).join(""); }
export function depuisHex(h: string): Rgb { return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb; }

export function luminance(c: Rgb): number {
  return 0.2126 * decoder(c[0]) + 0.7152 * decoder(c[1]) + 0.0722 * decoder(c[2]);
}

/** Rapport de contraste WCAG (1 à 21). */
export function contraste(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
