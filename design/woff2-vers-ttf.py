# Convertit les woff2 (Fontsource, OFL) en TTF statiques pour WPF (pack URI /Polices/#Famille).
# Dépendances de construction : fontTools (MIT), brotli (MIT). Usage : python3 design/woff2-vers-ttf.py (depuis blanche/) ; sortie design/out/fonts/
import json, pathlib
from fontTools.ttLib import TTFont
ICI = pathlib.Path(__file__).parent
T = json.loads((ICI / "tokens.json").read_text())
NM = ICI.parent / "maquettes/_build/node_modules/@fontsource"
for fam, poids in T["typo_xaml"]["ttf"]:
    src = NM / fam / "files" / f"{fam}-latin-{poids}-normal.woff2"
    f = TTFont(str(src)); f.flavor = None
    assert "fvar" not in f, "police variable : instancier d'abord"
    # Les sous-ensembles Fontsource sont des instances de polices variables : leur table name garde
    # des noms d'instance (« ExtraLight », « 96pt ») que WPF prendrait pour la famille. On réécrit
    # une table name statique cohérente avec le pack URI /Polices/#<famille> du XAML.
    famille = T["typo_xaml"]["familles"][{"atkinson-hyperlegible-next": "f-texte", "atkinson-hyperlegible-mono": "f-chiffres", "bricolage-grotesque": "f-titre"}[fam]]
    style = {400: "Regular", 600: "SemiBold", 700: "Bold"}[poids]
    ribbi = poids in (400, 700)
    nt = f["name"]
    for nid in (1, 2, 3, 4, 6, 16, 17): nt.removeNames(nameID=nid)
    def pose(nid, v): nt.setName(v, nid, 3, 1, 0x409); nt.setName(v, nid, 1, 0, 0)
    pose(1, famille if ribbi else f"{famille} {style}"); pose(2, style if ribbi else "Regular")
    pose(3, f"LORIOT:{famille}-{style}"); pose(4, f"{famille} {style}"); pose(6, (famille + "-" + style).replace(" ", ""))
    pose(16, famille); pose(17, style)
    os2 = f["OS/2"]; os2.usWeightClass = poids
    os2.fsSelection = (os2.fsSelection & ~0b1100001) | (0b100000 if poids == 700 else 0b1000000 if poids == 400 else 0)
    f["head"].macStyle = 1 if poids == 700 else 0
    dst = ICI / "out" / "fonts" / f"{fam}-{poids}.ttf"; f.save(str(dst))
    print(dst.name, "|", nt.getDebugName(16), "|", nt.getDebugName(17), "| poids", os2.usWeightClass, "|", len(f.getGlyphOrder()), "glyphes")
