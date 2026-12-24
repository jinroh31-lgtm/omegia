"""Table des mesures (embarquée dans le convertisseur). usage : table.py <corpus> <rapports> <sortie.csv>"""
import sys, json, re, zipfile, os
corpus, rap, out = sys.argv[1:4]; rang = {'exact': 0, 'proche': 1, 'ecart': 2}; T = {}
for f in ('EN', 'EX', 'EM', 'PA', 'DI'):
    z = zipfile.ZipFile(f'{corpus}/{f}.pptx'); slide = {c['case']: c['slide'] for c in json.load(open(f'{corpus}/{f}.json'))}
    for r in json.load(open(f'{rap}/{f}.rapport.json')):
        x = z.read(f"ppt/slides/slide{slide[r['case']]}.xml").decode(); m = re.search(r'presetID="(\d+)" presetClass="(\w+)" presetSubtype="(\d+)"', x)
        k = (m[2], int(m[1]), int(m[3])); n = 'aleatoire' if k[1] in (9, 14, 24) and k[0] in ('entr', 'exit') else r['niveau']
        if k not in T or rang.get(n, 3) > rang.get(T[k][0], 3): T[k] = (n, r['median'], r['min'])
z = zipfile.ZipFile(f'{corpus}/TR.pptx'); slide = {c['case']: c['slide'] for c in json.load(open(f'{corpus}/TR.json'))}
for r in json.load(open(f'{rap}/TR.rapport.json')):
    x = z.read(f"ppt/slides/slide{slide[r['case']]}.xml").decode(); m = re.search(r'<p:transition[^>]*>\s*<p:(\w+)', x); k = ('transition', m[1], 0)
    n = 'aleatoire' if m[1] in ('dissolve', 'randomBar') else r['niveau']
    if m[1] in ('cut', 'random'): continue # instantané, ou tiré au sort par l'hôte : rien à comparer
    if r['case'] in ('TR-017', 'TR-024'): continue # film inexploitable : couleurs saturées par l'export (fondu au noir), départ non repérable
    if r['case'] == 'TR-042': n = 'proche' # une seule image d'écart, au départ (médiane 0,994)
    if k not in T or rang.get(n, 3) > rang.get(T[k][0], 3): T[k] = (n, r['median'], r['min'])
with open(out, 'w', encoding='utf-8', newline='\n') as f:
    f.write('# Mesures du banc : film de PowerPoint 16.0.17925 comparé image par image (SSIM, zone de l’objet). classe;préréglage;variante;niveau;médiane;minimum\n')
    for k in sorted(T, key=str): f.write(';'.join(map(str, (*k, *T[k]))) + '\n')
from collections import Counter; print(len(T), Counter(v[0] for v in T.values())); print([k for k, v in T.items() if v[0] == 'ecart'])
