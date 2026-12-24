// Générateur unique des jetons (architecture §5.3, D-10).
// Référence I0 du générateur (§5.3) : repris tel quel par @loriot/design-core (test de parité).
// Exécution : node --experimental-strip-types design/build-tokens.ts   (depuis blanche/)
// Entrées : design/tokens.json, design/ruban-palette.json, design/icons/*.svg
// Sorties (design/out/, versionnées) :
//   tokens.css        WebView2 de l'application ET lecteur : sRGB hexadécimal, bloc sombre groupé, sans light-dark(), sans @font-face
//   polices.css       @font-face locales de l'application (WebView2, hôte virtuel) — jamais dans le lecteur (§4.4)
//   xaml/Tokens.{Clair,Sombre,ContrasteEleve}.xaml  même liste de clés (contrôlée), typographie comprise
//   xaml/Icons.xaml   géométries WPF ; icons.svg  symboles
//   contrastes.json   contrôle WCAG (échec => code de sortie 1)
//   ruban-couleurs.json  couleurs résolues pour la rastérisation des PNG du ruban (4 thèmes)
// + maquettes/tokens.css = polices.css + tokens.css (commodité des maquettes autonomes)
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { oklchVersSrgb, quantifier, versHex, contraste, type Rgb } from "./design-core/contraste.ts";

const ICI = dirname(fileURLToPath(import.meta.url));
const BLANCHE = join(ICI, "..");
const OUT = join(ICI, "out");
const R = JSON.parse(readFileSync(join(ICI, "ruban-palette.json"), "utf8"));
mkdirSync(join(OUT, "xaml"), { recursive: true });
const T = JSON.parse(readFileSync(join(ICI, "tokens.json"), "utf8"));

type Theme = "clair" | "sombre";
const THEMES: Theme[] = ["clair", "sombre"];
const rgb: Record<Theme, Record<string, Rgb>> = { clair: {}, sombre: {} };
for (const th of THEMES) for (const [k, v] of Object.entries<any>(T.couleurs[th])) rgb[th][k] = quantifier(oklchVersSrgb(...(v.oklch as [number, number, number])));
const fixes: Record<string, Rgb> = {};
for (const [k, v] of Object.entries<any>(T.couleurs_fixes)) fixes[k] = quantifier(oklchVersSrgb(...(v.oklch as [number, number, number])));
const cles = Object.keys(T.couleurs.clair);
for (const k of Object.keys(T.couleurs.sombre)) if (!cles.includes(k)) throw new Error(`clé ${k} absente du thème clair`);

// ---------- contrastes ----------
const lignes: any[] = []; let echecs = 0;
const verdict = (r: number, s: number) => { const e = r < s; if (e) echecs++; return e ? "ÉCHEC" : "OK"; };
for (const th of THEMES) {
  for (const [a, b, s] of T.contrastes) { const r = contraste(rgb[th][a], rgb[th][b]); lignes.push({ theme: th, avant: a, fond: b, rapport: +r.toFixed(2), seuil: s, verdict: verdict(r, s) }); }
  for (const bg of T.focus_paires) { const r = Math.max(contraste(rgb[th]["focus-int"], rgb[th][bg]), contraste(rgb[th]["focus-ext"], rgb[th][bg])); lignes.push({ theme: th, avant: "anneau de focus (meilleur des deux)", fond: bg, rapport: +r.toFixed(2), seuil: 3, verdict: verdict(r, 3) }); }
}
for (const [a, b, s] of T.contrastes_fixes) { const r = contraste(fixes[a], fixes[b]); lignes.push({ theme: "fixe", avant: a, fond: b, rapport: +r.toFixed(2), seuil: s, verdict: verdict(r, s) }); }
// pastilles de fidélité du ruban sur le fond du ruban de chaque thème de l'hôte (≥ 3:1, liseré compris)
const FOND_RUBAN: Record<Theme, Rgb> = { clair: [245 / 255, 245 / 255, 245 / 255], sombre: [44 / 255, 44 / 255, 44 / 255] };
const FID: Record<string, string> = { exact: "succes", approche: "avertissement", remplace: "info", nonpris: "erreur" };
for (const th of THEMES) for (const [f, k] of Object.entries(FID)) { const r = contraste(rgb[th][k], FOND_RUBAN[th]); lignes.push({ theme: "ruban-" + th, avant: "pastille " + f, fond: "fond du ruban", rapport: +r.toFixed(2), seuil: 3, verdict: verdict(r, 3) }); }
writeFileSync(join(OUT, "contrastes.json"), JSON.stringify(lignes, null, 1));

// ---------- CSS : une déclaration par couleur, valeurs sRGB identiques au XAML ----------
const polices = (T.polices as [string, number, string][]).map(([f, p, fic]) => `@font-face { font-family: "${f}"; font-weight: ${p}; font-style: normal; font-display: swap; src: url("assets/fonts/${fic}") format("woff2"); }`);
const sombre = (ind: string) => cles.filter((k) => versHex(rgb.clair[k]) !== versHex(rgb.sombre[k])).map((k) => `${ind}--c-${k}: ${versHex(rgb.sombre[k])};`).concat([`${ind}--ombre-flottant: 0 0 0 1px ${versHex(rgb.sombre["bordure"])};`, `${ind}color-scheme: dark;`]);
const corps: string[] = [":root {"];
for (const g of ["typo", "espace", "rayon", "cibles", "mouvement"]) for (const [k, v] of Object.entries(T[g])) corps.push(`  --${k}: ${v};`);
for (const k of cles) corps.push(`  --c-${k}: ${versHex(rgb.clair[k])};`);
for (const k of Object.keys(fixes)) corps.push(`  --c-${k}: ${versHex(fixes[k])}; /* fixe : contenu à fond propre */`);
corps.push("  --ombre-flottant: 0 8px 24px rgb(10 30 40 / 0.18);", "  color-scheme: light;", "}");
corps.push("/* Thème sombre : un seul bloc de valeurs, appliqué par choix explicite ou par préférence du système */");
corps.push(':root[data-theme="sombre"], [data-theme="sombre"] {', ...sombre("  "), "}");
corps.push('@media (prefers-color-scheme: dark) {', '  :root:not([data-theme="clair"]) {', ...sombre("    "), "  }", "}");
corps.push(':root[data-theme="clair"], [data-theme="clair"] { color-scheme: light; }');
corps.push("@media (prefers-reduced-motion: reduce) { :root { --d-instant: 0ms; --d-rapide: 0ms; --d-normal: 80ms; --d-lent: 80ms; } }");
const entete = "/* GÉNÉRÉ par design/build-tokens.ts depuis design/tokens.json — ne pas modifier.\n   Couleurs en sRGB hexadécimal (mêmes valeurs que le XAML et contrastes.json) ; pas de light-dark() ; aucune ressource distante. */\n";
writeFileSync(join(OUT, "tokens.css"), entete + corps.join("\n") + "\n");
writeFileSync(join(OUT, "polices.css"), "/* GÉNÉRÉ — @font-face locales de l'application (fichiers servis par l'hôte virtuel). Jamais dans le lecteur publié (§4.4). */\n" + polices.join("\n") + "\n");
writeFileSync(join(BLANCHE, "maquettes", "tokens.css"), entete + polices.join("\n") + "\n\n" + corps.join("\n") + "\n");

// ---------- XAML : mêmes clés dans les trois dictionnaires ----------
const nom = (k: string) => "C." + k.split("-").map((p) => p[0].toUpperCase() + p.slice(1)).join("");
const ns = '<ResourceDictionary xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" xmlns:sys="clr-namespace:System;assembly=mscorlib">\n';
function communs(): string[] {
  const o: string[] = [];
  for (const [k, v] of Object.entries<string>(T.rayon)) o.push(`  <CornerRadius x:Key="${nom(k)}">${parseFloat(v)}</CornerRadius>`);
  for (const [k, v] of Object.entries<string>(T.espace)) o.push(`  <Thickness x:Key="${nom(k)}">${parseFloat(v)}</Thickness>`);
  for (const [k, v] of Object.entries<string>(T.typo)) if (/^tl?-\d/.test(k)) o.push(`  <sys:Double x:Key="${nom(k)}">${parseFloat(v)}</sys:Double>`);
  for (const [k, fam] of Object.entries<string>(T.typo_xaml.familles)) o.push(`  <FontFamily x:Key="${nom(k)}">${T.typo_xaml.pack}${fam}</FontFamily>`);
  for (const k of ["interligne", "interligne-serre"]) o.push(`  <sys:Double x:Key="${nom(k)}">${parseFloat(T.typo[k])}</sys:Double>`);
  for (const [k, g] of Object.entries<number>(T.typo_xaml.graisses)) o.push(`  <FontWeight x:Key="${nom("g-" + k)}">${g === 400 ? "Normal" : g === 600 ? "SemiBold" : "Bold"}</FontWeight>`);
  return o;
}
const dicts: Record<string, string[]> = {};
for (const th of THEMES) {
  const o = [...cles.map((k) => `  <SolidColorBrush x:Key="${nom(k)}" Color="${versHex(rgb[th][k])}"/>`), ...Object.keys(fixes).map((k) => `  <SolidColorBrush x:Key="${nom(k)}" Color="${versHex(fixes[k])}"/>`), ...communs()];
  dicts[th === "clair" ? "Tokens.Clair.xaml" : "Tokens.Sombre.xaml"] = o;
}
const SYS = T.contrasteEleve.systeme as Record<string, string>;
dicts["Tokens.ContrasteEleve.xaml"] = [...[...cles, ...Object.keys(fixes)].map((k) => {
  const s = SYS[k]; if (!s) throw new Error(`contraste élevé : rôle système manquant pour ${k}`);
  return `  <SolidColorBrush x:Key="${nom(k)}" Color="{DynamicResource {x:Static SystemColors.${s}ColorKey}}"/>`;
}), ...communs()];
const clesDe = (l: string[]) => l.map((x) => /x:Key="([^"]+)"/.exec(x)![1]).sort().join("|");
const ref = clesDe(dicts["Tokens.Clair.xaml"]);
for (const [f, l] of Object.entries(dicts)) {
  if (clesDe(l) !== ref) throw new Error(`${f} : clés différentes du dictionnaire clair`);
  writeFileSync(join(OUT, "xaml", f), ns + "  <!-- GÉNÉRÉ par build-tokens.ts — ne pas modifier -->\n" + l.join("\n") + "\n</ResourceDictionary>\n");
}
// paires système à contrôler en contraste élevé : jamais la même couleur système pour un texte et son fond
for (const [a, b] of T.contrasteEleve.paires) if (SYS[a] === SYS[b]) throw new Error(`contraste élevé : ${a} et ${b} reçoivent tous deux ${SYS[a]}`);

// ---------- icônes ----------
const ic = readdirSync(join(ICI, "icons")).filter((f) => f.endsWith(".svg") && !f.includes("duotone"));
const geo: string[] = [], sym: string[] = [];
for (const f of ic) {
  const s = readFileSync(join(ICI, "icons", f), "utf8"), n = f.replace(".svg", "");
  const d = [...s.matchAll(/<path[^>]* d="([^"]+)"/g)].map((m) => m[1]).join(" ");
  if (d) geo.push(`  <Geometry x:Key="I.${n}">${d}</Geometry>`);
  sym.push(`<symbol id="i-${n}" viewBox="0 0 256 256">${s.replace(/^.*?<svg[^>]*>|<\/svg>\s*$/gs, "")}</symbol>`);
}
writeFileSync(join(OUT, "xaml", "Icons.xaml"), ns + "  <!-- GÉNÉRÉ : tracés Phosphor (MIT), grille 256 -->\n" + geo.join("\n") + "\n</ResourceDictionary>\n");
writeFileSync(join(OUT, "icons.svg"), `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">${sym.join("")}</svg>\n`);

// ---------- palette du ruban (4 thèmes) ----------
const pal: any = { source: "design/ruban-palette.json", echelles: R.echelles, tailles: R.tailles, themes: R.themes, fond_ruban: { clair: versHex(FOND_RUBAN.clair), sombre: versHex(FOND_RUBAN.sombre) } };
for (const th of R.themes) {
  const v = R[th]; const conv = (x: number[]) => (th.startsWith("monochrome") ? (x[0] ? "#FFFFFF" : "#000000") : versHex(quantifier(oklchVersSrgb(x[0], x[1], x[2]))));
  pal[th] = { trait: conv(v.trait), second: conv(v.second), fidelite: th.startsWith("monochrome") ? null : Object.fromEntries(Object.entries(FID).map(([f, k]) => [f, versHex(rgb[th as Theme][k])])) };
}
writeFileSync(join(OUT, "ruban-couleurs.json"), JSON.stringify(pal, null, 1));

console.log(`${lignes.length} contrôles de contraste, ${echecs} échec(s) ; ${Object.keys(dicts).length} XAML aux mêmes clés (${ref.split("|").length}) ; ${geo.length} géométries`);
for (const l of lignes) if (l.verdict !== "OK") console.log("  ÉCHEC", JSON.stringify(l));
process.exit(echecs ? 1 : 0);
