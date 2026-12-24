#!/usr/bin/env python3
"""Définitions des formes prédéfinies (ECMA-376, fichier redistribué par Apache POI, licence Apache 2.0) → table compacte du rendu et liste des noms."""
import xml.etree.ElementTree as T, json, os
here = os.path.dirname(os.path.abspath(__file__)); root = T.parse(here + '/../fixtures/normes/presetShapeDefinitions.xml').getroot(); t = lambda e: e.tag.split('}')[-1]; out = {}
def pt(e): return e.get('x') + ' ' + e.get('y')
for s in root:
    d = {}
    for part in s:
        k = t(part); gds = [g for g in part if t(g) == 'gd']
        if k == 'avLst' and gds: d['a'] = ';'.join(g.get('name') + ' ' + g.get('fmla') for g in gds)
        if k == 'gdLst' and gds: d['g'] = ';'.join(g.get('name') + ' ' + ' '.join(g.get('fmla').split()) for g in gds)
        if k == 'rect': d['r'] = ' '.join(part.get(x) for x in 'ltrb')
        if k == 'pathLst':
            d['p'] = []
            for p in part:
                c = []
                for e in p:
                    n = t(e); q = [pt(x) for x in e]
                    c.append({'moveTo': 'M', 'lnTo': 'L', 'cubicBezTo': 'C', 'quadBezTo': 'Q', 'close': 'Z'}[n] + ' ' + ' '.join(q) if n != 'arcTo' else 'A ' + ' '.join(e.get(x) for x in ('wR', 'hR', 'stAng', 'swAng')))
                o = [';'.join(x.strip() for x in c), p.get('fill', 'norm'), 0 if p.get('stroke') in ('0', 'false') else 1]
                if p.get('w'): o += [int(p.get('w')), int(p.get('h'))]
                d['p'].append(o)
    out[t(s)] = d
open(here + '/../packages/render/src/preset-data.ts', 'w', encoding='utf-8').write('// Produit par scripts/build-presets.py — ne pas modifier. Source : ECMA-376 (presetShapeDefinitions.xml), redistribué par Apache POI, licence Apache 2.0.\n/* eslint-disable */\nexport interface PresetDef { a?: string; g?: string; r?: string; p?: [string, string, number, number?, number?][] }\nexport const PRESET_DATA: Record<string, PresetDef> = JSON.parse(' + json.dumps(json.dumps(out, separators=(',', ':'), ensure_ascii=False), ensure_ascii=False) + ');\n')
open(here + '/../../dotnet/Loriot.Ooxml/PresetNames.cs', 'w', encoding='utf-8').write('namespace Loriot.Ooxml;\n\n/// <summary>Formes prédéfinies dessinées par le lecteur (produit par web/scripts/build-presets.py).</summary>\ninternal static class PresetNames\n{\n    public static readonly HashSet<string> All = new("' + ' '.join(sorted(out)) + '".Split(\' \'), StringComparer.Ordinal);\n}\n')
print(len(out), 'formes')
