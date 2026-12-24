// Graphiques : place du tracé, du titre et de la légende, et échelles effectives, lues dans l'hôte (F-007).
using Loriot.Model;

namespace Loriot.Convert;

public static class HostCharts
{
    static Box? B(double[]? v) => v == null || v[2] <= 0 || v[3] <= 0 ? null : new Box { X = (long)(v[0] * 12700), Y = (long)(v[1] * 12700), Cx = (long)(v[2] * 12700), Cy = (long)(v[3] * 12700) };

    public static void Apply(ChartNode n, OmChart c)
    {
        if (n.Recent == true) return; n.Plot = B(c.Plot) ?? n.Plot; if (n.Title != null) n.Title.Box = B(c.Title); if (n.Legend != null) n.Legend.Box = B(c.Legend) ?? n.Legend.Box; if (n.Groups.Count == 0) return;
        var first = n.Groups[0]; var other = n.Groups.FirstOrDefault(g => g.ValAxis != first.ValAxis);
        foreach (var a in c.Axes)
        {
            var g = a.Group == 1 ? first : other; var x = n.Axes.FirstOrDefault(q => q.Id == (a.Type == 1 ? g?.CatAxis : g?.ValAxis)); if (x == null) continue; if (x.Title != null) x.Title.Box = B(a.Title);
            if (x.Kind != "val" || a.Min is not { } lo || a.Max is not { } hi || !(hi > lo)) continue; x.Min = lo; x.Max = hi; if (a.Major is > 0) x.Major = a.Major;
        }
        if (n.Fidelity.Reason?.Contains("place du tracé") == true) n.Fidelity = FidelityStatus.Exact;
    }
}
