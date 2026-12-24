namespace Loriot.HostBridge;

/// <summary>Où poser une image nouvelle : le plus grand espace libre de la diapositive, sinon le centre.</summary>
public static class FreeSpot
{
    public readonly record struct Box(double X, double Y, double W, double H);

    public static Box Find(double slideW, double slideH, double w, double h, IReadOnlyList<Box> taken)
    {
        w = Math.Max(1, w); h = Math.Max(1, h); double most = Math.Min(slideW * 0.6 / w, slideH * 0.6 / h), pad = slideW * 0.02; Box At(double cx, double cy, double k) => new(cx - w * k / 2, cy - h * k / 2, w * k, h * k); var centre = At(slideW / 2, slideH / 2, most);
        // un fond ou un cadre qui couvre presque tout n'est pas un obstacle
        var l = taken.Where(t => t.W > 0 && t.H > 0 && t.W * t.H < slideW * slideH * 0.7).Select(t => new Box(t.X - pad, t.Y - pad, t.W + 2 * pad, t.H + 2 * pad)).Take(24).ToList(); if (!l.Any(t => Hits(t, centre))) return centre;
        var xs = l.SelectMany(t => new[] { t.X, t.X + t.W }).Append(pad).Append(slideW - pad).Where(x => x >= pad && x <= slideW - pad).Distinct().OrderBy(x => x).ToList(); var ys = l.SelectMany(t => new[] { t.Y, t.Y + t.H }).Append(pad).Append(slideH - pad).Where(y => y >= pad && y <= slideH - pad).Distinct().OrderBy(y => y).ToList();
        double best = 0, far = 0; var spot = centre;
        for (var a = 0; a < xs.Count; a++) for (var b = a + 1; b < xs.Count; b++) for (var c = 0; c < ys.Count; c++) for (var d = c + 1; d < ys.Count; d++)
        {
            double fw = xs[b] - xs[a], fh = ys[d] - ys[c], k = Math.Min(most, Math.Min(fw / w, fh / h)); if (k < best - 1e-6) continue; var free = new Box(xs[a], ys[c], fw, fh); if (l.Any(t => Hits(t, free))) continue;
            var z = At(xs[a] + fw / 2, ys[c] + fh / 2, k); var off = Math.Abs(z.X + z.W / 2 - slideW / 2) + Math.Abs(z.Y + z.H / 2 - slideH / 2); if (k > best + 1e-6 || off < far) { best = k; far = off; spot = z; }
        }
        return best >= most * 0.4 ? spot : centre;   // trop petit pour être utile : au centre, l'auteur déplacera
    }
    static bool Hits(Box a, Box b) => a.X < b.X + b.W - 0.01 && b.X < a.X + a.W - 0.01 && a.Y < b.Y + b.H - 0.01 && b.Y < a.Y + a.H - 0.01;
}
