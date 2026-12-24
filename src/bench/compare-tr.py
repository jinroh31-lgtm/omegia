"""Transitions : film ↔ captures. usage : compare-tr.py <film> <cas.json> <captures> <rapport.json> [planche.png n,n,…]"""
import sys, json, glob, cv2, numpy as np
sys.argv, A = [sys.argv[0]], sys.argv; cv2.setNumThreads(1)
film, cas, cap, rep = A[1:5]; voulu = [int(x) for x in A[6].split(',')] if len(A) > 6 else None
cases = json.load(open(cas, encoding='utf-8')); hi = max([int(p[-3:]) for p in glob.glob(cap + '/TR-*')] or [0])
def code(im):
    n = 0
    for b in range(10):
        l = im[524, 12 + 10 * b].mean(); n |= (1 << b) if l < 110 else 0
        if 60 < l < 200: return -1
    return n
def ssim(a, b):
    C1, C2 = 6.5025, 58.5225; f = lambda x: cv2.boxFilter(x, -1, (8, 8)); ma, mb = f(a), f(b); va, vb, c = f(a * a) - ma * ma, f(b * b) - mb * mb, f(a * b) - ma * mb
    return float((((2 * ma * mb + C1) * (2 * c + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2))).mean())
P = lambda im: cv2.GaussianBlur(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), .8)
v = cv2.VideoCapture(film); F = []; codes = []
while True:
    ok, im = v.read()
    if not ok or (codes and codes[-1] == hi + 1): break
    F.append(cv2.imencode('.jpg', im, [1, 97])[1]); codes.append(code(im))
small = [cv2.imdecode(b, 1)[:510:6, ::6].astype(np.int16) for b in F]; mv = np.array([0] + [np.abs(a - b).mean() for a, b in zip(small[1:], small)]) > .25
# repos : au moins 9 images immobiles portant le code n ; la transition suivante part à la première image qui bouge
hold = {}; i = 0
while i < len(F):
    j = i
    while j + 1 < len(F) and not mv[j + 1]: j += 1
    if j - i >= 9 and codes[(i + j) // 2] > 0: hold[int(codes[(i + j) // 2])] = (i, j)
    i = j + 1
codes = np.array(codes); res = []; sheet = []
for c in cases:
    n = c['slide']
    if voulu and n not in voulu: continue
    fs = sorted(glob.glob(f"{cap}/{c['case']}/*.jpg")); prev = hold.get(n - 1)
    if not fs or not prev: continue
    # fin de la diapositive précédente = dernière image de la plus longue plage portant son code
    b0 = prev[1]
    C = [cv2.resize(cv2.imread(f), (960, 540), interpolation=cv2.INTER_AREA) for f in fs]; best = None
    for sh in range(-8, 4):
        idx = [(k, b0 + 2 * k + sh) for k in range(len(C)) if 0 <= b0 + 2 * k + sh < len(F)]
        O = [cv2.imdecode(F[j], 1) for _, j in idx]; e = float(np.mean([np.abs(o[::4, ::4].astype(int) - C[k][::4, ::4]).mean() for o, (k, _) in zip(O, idx)]))
        if best is None or e < best[0]: best = (e, sh, idx, O)
    e, sh, idx, O = best; s = [ssim(P(o), P(C[k])) for o, (k, _) in zip(O, idx)]; med, mn = float(np.median(s)), min(s)
    niv = 'exact' if med >= .97 and mn >= .93 else 'proche' if med >= .93 and mn >= .80 else 'ecart'
    res.append({'case': c['case'], 'type': c['type'], 'median': round(med, 4), 'min': round(mn, 4), 'ecartCouleur': round(e, 2), 'shift': sh, 'niveau': niv})
    if voulu:
        pick = [min(len(idx) - 1, i) for i in (1, 3, 5, 7, 9, 11, 13, 14)]; R = lambda X: np.hstack([cv2.copyMakeBorder(cv2.resize(x, (238, 134)), 1, 1, 1, 1, 0, value=(0, 0, 255)) for x in X])
        sheet += [R([O[i] for i in pick]), R([C[idx[i][0]] for i in pick]), np.full((5, 1920, 3), 255, np.uint8)]
json.dump(res, open(rep, 'w'), indent=1)
for r in sorted(res, key=lambda r: r['min']): print(r['case'], r['type'], 'méd %.3f min %.3f couleur %.1f décal %d %s' % (r['median'], r['min'], r['ecartCouleur'], r['shift'], r['niveau']))
from collections import Counter; print(len(res), dict(Counter(r['niveau'] for r in res)))
if sheet: cv2.imwrite(A[5], np.vstack(sheet))
