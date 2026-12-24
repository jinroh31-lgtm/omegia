"""Compare le film de PowerPoint aux captures du module. usage : compare.py <film> <cas.json> <captures> <rapport.json> [planche.png cas,cas]"""
import sys, json, os, glob, cv2, numpy as np
film, cas, cap, rep = sys.argv[1:5]
cases = json.load(open(cas, encoding='utf-8'))
G = lambda im: cv2.GaussianBlur(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 0.8)
def ssim(a, b, roi):
    y0, y1, x0, x1 = roi; a, b = a[y0:y1, x0:x1], b[y0:y1, x0:x1]; C1, C2 = 6.5025, 58.5225; f = lambda x: cv2.boxFilter(x, -1, (8, 8)); ma, mb = f(a), f(b)
    va, vb, cab = f(a * a) - ma * ma, f(b * b) - mb * mb, f(a * b) - ma * mb
    s = ((2 * ma * mb + C1) * (2 * cab + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2)); return float(s.mean())
def zone(a, b):
    """Zone de CETTE image : boîte de tout ce qui est dessiné dans l'un ou l'autre flux (le fond vide ne compte pas)."""
    m = (a < 245) | (b < 245); m[515:, :100] = False; ys, xs = np.where(m)
    if len(ys) == 0: return (0, 540, 0, 960)
    y0, y1, x0, x1 = ys.min() - 6, ys.max() + 6, xs.min() - 6, xs.max() + 6; dy, dx = max(0, 122 - (y1 - y0)) // 2, max(0, 212 - (x1 - x0)) // 2 # jamais plus petite que l'objet
    return (max(y0 - dy, 0), min(y1 + dy, 540), max(x0 - dx, 0), min(x1 + dx, 960))
def code(im):
    n = 0
    for b in range(10):
        l = im[524, 12 + 10 * b].mean(); n |= (1 << b) if l < 110 else 0
    return n
cv2.setNumThreads(1); seg = {}; v = cv2.VideoCapture(film)
while True:
    ok, im = v.read()
    if not ok: break
    seg.setdefault(code(im), []).append(cv2.imencode('.png', im, [cv2.IMWRITE_PNG_COMPRESSION, 1])[1])
D = lambda b: cv2.imdecode(b, 1)
res = []; planche = {}; voulu = sys.argv[6].split(',') if len(sys.argv) > 6 else []
for c in cases:
    if voulu and c['case'] not in voulu: continue
    fs = sorted(glob.glob(f"{cap}/{c['case']}/*.jpg")); o = seg.get(c['slide'], [])
    if not fs or not o: continue
    O = [D(x) for x in o]; C = [cv2.resize(cv2.imread(f), (960, 540), interpolation=cv2.INTER_AREA) for f in fs]; go = [G(x) for x in O]; gc = [G(x) for x in C]
    # zone d'intérêt : tout ce qui bouge ou diffère du blanc dans l'un des deux flux
    m = np.zeros((540, 960), bool)
    for g in go + gc: m |= g < 245
    m[515:, :100] = False; ys, xs = np.where(m)
    roi = (0, 540, 0, 960) if len(ys) == 0 else (max(ys.min() - 8, 0), min(ys.max() + 8, 540), max(xs.min() - 8, 0), min(xs.max() + 8, 960))
    best = None
    if len(O) < 6 or len(C) < 3: continue
    for sh in range(-2, 5):
        idx = [(k, 2 * k + sh) for k in range(len(C)) if 0 <= 2 * k + sh < len(O)]
        if not idx: continue
        q = (-float(np.mean([np.abs(go[j][roi[0]:roi[1]:3, roi[2]:roi[3]:3] - gc[k][roi[0]:roi[1]:3, roi[2]:roi[3]:3]).mean() for k, j in idx])), sh, idx)
        if best is None or q[0] > best[0]: best = q
    _, sh, idx = best; s = [ssim(go[j], gc[k], zone(go[j], gc[k])) for k, j in idx]; w = int(np.argmin(s)); med = float(np.median(s)); mn = min(s)
    niv = 'exact' if med >= .97 and mn >= .93 else 'proche' if med >= .95 and mn >= .80 else 'ecart'
    res.append({**{k: c[k] for k in ('case', 'effect', 'type', 'param', 'durMs')}, 'median': round(med, 4), 'min': round(mn, 4), 'worst': idx[w][0], 'shift': sh, 'niveau': niv, 'n': len(O)})
    if c['case'] in voulu:
        n = len(idx); pick = [idx[min(n - 1, int(i * (n - 1) / 7))] for i in range(8)]
        planche[c['case']] = np.vstack([np.hstack([cv2.resize(X, (240, 135)) for X in [O[j] for _, j in pick]]), np.hstack([cv2.resize(X, (240, 135)) for X in [C[k] for k, _ in pick]]), np.full((6, 1920, 3), (0, 0, 255), np.uint8)])
json.dump(res, open(rep, 'w'), ensure_ascii=False, indent=1)
for r in sorted(res, key=lambda r: r['min']) if not voulu else [r for r in res if r['case'] in voulu]:
    if r['niveau'] != 'exact' or voulu: print(f"{r['case']} {str(r['type'])+' '+r['param']:12} méd {r['median']:.3f} min {r['min']:.3f} image {r['worst']:3} décal {r['shift']} {r['niveau']}")
from collections import Counter; print(film[-6:-4], len(res), dict(Counter(r['niveau'] for r in res)))
if planche: cv2.imwrite(sys.argv[5], np.vstack([planche[k] for k in voulu if k in planche]))
