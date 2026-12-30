# Rastérise une icône du ruban : 4 thèmes × 2 tailles × 6 échelles. Couleur (icons/couleur) en clair et en sombre, duotone en contraste élevé. Usage : python3 gen_ruban_icone.py <nom> [dossier]
import json,re,subprocess,sys,pathlib
D=pathlib.Path(__file__).parent;n=sys.argv[1];out=pathlib.Path(sys.argv[2]) if len(sys.argv)>2 else D/'out/ribbon';P=json.loads((D/'ruban-palette.json').read_text());C=json.loads((D/'out/ruban-couleurs.json').read_text());s=(D/f'icons/{n}-duotone.svg').read_text() if (D/f'icons/{n}-duotone.svg').exists() else ''
def hexa(v): return v if isinstance(v,str) else '#%02x%02x%02x'%tuple(v)
for t in P['themes']:
    c=C[t];x=s.replace('fill="currentColor"',f'fill="{hexa(c["trait"])}"').replace('opacity="0.2"',f'fill="{hexa(c["second"])}" opacity="{OP if (OP:=c.get("opacite")) else (".25" if t.startswith("mono") else ".55")}"')
    if not t.startswith('mono') and (q:=D/f'icons/couleur/{n}.svg').exists(): x=q.read_text()
    (out/t).mkdir(parents=True,exist_ok=True)
    for z in P['tailles']:
        for e in P['echelles']: subprocess.run(['rsvg-convert','-w',str(round(z*e/100)),'-o',str(out/t/f'{n}-{z}-{e}.png')],input=x.encode(),check=True)
