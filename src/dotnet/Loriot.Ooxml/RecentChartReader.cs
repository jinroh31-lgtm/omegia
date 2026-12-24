// Graphiques récents (F-007) : cascade, compartimentage, rayons de soleil, histogramme, Pareto, boîtes à moustaches, entonnoir (partie « chartex »).
// La carte géographique garde l'image que l'hôte range dans le fichier : ses contours viennent d'un service en ligne.
using System.Globalization;
using System.Xml.Linq;
using Loriot.Model;
using static Loriot.Ooxml.Ns;

namespace Loriot.Ooxml;

internal sealed partial class SlideReader
{
    static readonly XNamespace Cx = "http://schemas.microsoft.com/office/drawing/2014/chartex", Cs = "http://schemas.microsoft.com/office/drawing/2012/chartStyle";
    static bool? On(XElement? e, string a) => (string?)e?.Attribute(a) is { } v ? v is not ("0" or "false") : null;
    static string Fr(double v) => Math.Round(v, 10).ToString("R", CultureInfo.InvariantCulture);

    SceneNode? ReadRecentChart(XElement e)
    {
        var rid = (string?)e.Descendants(Cx + "chart").FirstOrDefault()?.Attribute(R + "id"); if (rid == null || !_r.Rels(_curPart).TryGetValue(rid, out var rel) || rel.External || _r.Xml(rel.Target)?.Root is not { } space || space.Element(Cx + "chart") is not { } chart || chart.Element(Cx + "plotArea") is not { } plot || plot.Element(Cx + "plotAreaRegion") is not { } region) return null;
        var sers = region.Elements(Cx + "series").Where(x => On(x, "hidden") != true).ToList(); var kind = (string?)sers.FirstOrDefault()?.Attribute("layoutId"); var type = kind switch { "waterfall" => "waterfall", "treemap" => "treemap", "sunburst" => "sunburst", "clusteredColumn" => "histogram", "boxWhisker" => "box", "funnel" => "funnel", _ => null }; if (type == null) return null;
        var n = new ChartNode { Recent = true }; Base(n, e, e.Element(P + "nvGraphicFramePr"), null); if (_r.Bytes(rel.Target) is { } raw) _fpParts.Add(raw); var prev = _curPart; _curPart = rel.Target;
        try
        {
            XElement? Side(string t) => _r.Rels(rel.Target).Values.Where(x => !x.External && x.Target.Contains(t, StringComparison.OrdinalIgnoreCase)).Select(x => _r.Xml(x.Target)?.Root).FirstOrDefault(x => x != null); var look = Side("/style"); var colours = Side("/colors");
            // sans avis de l'auteur : tailles et gris de la feuille de style du graphique
            XElement Look(string part, long size, string face, string? colour = null)
            {
                var own = Def(Said(space.Element(Cx + "txPr"))); var q = look?.Element(Cs + part); var d = new XElement(A + "defRPr", new XAttribute("sz", (long?)q?.Element(Cs + "defRPr")?.Attribute("sz") ?? size));
                d.Add(colour != null ? new XElement(A + "solidFill", new XElement(A + "schemeClr", new XAttribute("val", colour))) : new XElement(A + "solidFill", q?.Element(Cs + "fontRef")?.Elements().FirstOrDefault(x => x.Name.LocalName.EndsWith("Clr")) is { } fc && fc.Name.Namespace == A ? new XElement(fc) : new XElement(A + "schemeClr", new XAttribute("val", "tx1"), new XElement(A + "lumMod", new XAttribute("val", 65000)), new XElement(A + "lumOff", new XAttribute("val", 35000)))), new XElement(A + "latin", new XAttribute("typeface", face)));
                return new XElement(Cx + "txPr", new XElement(A + "bodyPr"), new XElement(A + "p", new XElement(A + "pPr", new XElement(A + "defRPr", Merge(new[] { own, d }, 1, false).Attributes(), Merge(new[] { own, d }, 1, false).Elements()))));
            }
            TextBody Styled(string text, XElement? own, XElement look0) { _chartTx = look0; return StyleText(text, Said(own)); }
            var small = "Segoe UI"; var grid = new Line { W = 9525, Fill = new SolidFill { Color = Mix(_theme.Resolve("tx1"), 0.15, 0.85) } };
            ChartText? Title(XElement? t, string auto, string part, long size)
            {
                if (t == null) return null; var tx = t.Element(Cx + "tx"); var own = t.Element(Cx + "txPr"); var rich = tx?.Element(Cx + "rich") ?? (own?.Descendants(A + "r").Any() == true ? own : null); var said = tx?.Element(Cx + "txData")?.Element(Cx + "v")?.Value; var sp = t.Element(Cx + "spPr"); _chartTx = Look(part, size, "+mn-lt");
                return new ChartText { Text = rich != null ? StyleRich(rich, null, 1, false) : StyleText(said ?? auto, Said(own)), Overlay = On(t, "overlay") == true ? true : null, Fill = ReadFill(sp), Line = sp?.Element(A + "ln") is { } l ? ReadLine(l, null) : null };
            }
            Fill Auto(int i) => Palette(colours, i) ?? AutoFill(i, 6);
            { var sp = space.Element(Cx + "spPr"); n.Fill = ReadFill(sp); n.Line = sp?.Element(A + "ln") is { } l ? ReadLine(l, null) : null; var pp = region.Element(Cx + "plotSurface")?.Element(Cx + "spPr"); n.PlotFill = ReadFill(pp); n.PlotLine = pp?.Element(A + "ln") is { } l1 ? ReadLine(l1, null) : null; }
            n.Title = Title(chart.Element(Cx + "title"), "Titre du graphique", "title", 1862);
            if (chart.Element(Cx + "legend") is { } lg) { var sp = lg.Element(Cx + "spPr"); n.Legend = new ChartLegend { Pos = (string?)lg.Attribute("pos") ?? "r", Align = (string?)lg.Attribute("align") is "min" or "max" ? (string?)lg.Attribute("align") : null, Overlay = On(lg, "overlay") == true ? true : null, Style = Styled("", lg.Element(Cx + "txPr"), Look("legend", 1197, small)), Fill = ReadFill(sp), Line = sp?.Element(A + "ln") is { } l ? ReadLine(l, null) : null }; }
            foreach (var a in plot.Elements(Cx + "axis"))
            {
                var cat = a.Element(Cx + "catScaling"); var vs = a.Element(Cx + "valScaling"); var ln = a.Element(Cx + "spPr")?.Element(A + "ln"); var nf = a.Element(Cx + "numFmt"); var id = (string?)a.Attribute("id") ?? ""; double? V(string k) => Num((string?)vs?.Attribute(k)); Line? G(string k) => a.Element(Cx + k) is not { } g ? null : g.Element(Cx + "spPr")?.Element(A + "ln") is { } gl ? ReadLine(gl, null) : grid;
                n.Axes.Add(new ChartAxis { Id = id, Kind = cat != null ? "cat" : "val", Pos = cat != null ? (type == "funnel" ? "l" : "b") : id == "2" ? "r" : "l", Deleted = On(a, "hidden") == true ? true : null, Min = V("min"), Max = V("max"), Major = V("majorUnit"), Minor = V("minorUnit"), Line = ln != null ? ReadLine(ln, null) : grid, Grid = G("majorGridlines"), MinorGrid = G("minorGridlines"), Tick = "none", MinorTick = "none", Labels = a.Element(Cx + "tickLabels") != null ? "nextTo" : "none", Format = On(nf, "sourceLinked") == true ? null : (string?)nf?.Attribute("formatCode") ?? ((string?)a.Element(Cx + "units")?.Attribute("unit") == "percentage" ? "0%" : null), Style = Styled("", a.Element(Cx + "txPr"), Look(cat != null ? "categoryAxis" : "valueAxis", 1197, small)), Title = Title(a.Element(Cx + "title"), "Titre de l'axe", "axisTitle", 1197) });
            }
            var main = new ChartGroup { Type = type, Gap = plot.Elements(Cx + "axis").Select(a => Num((string?)a.Element(Cx + "catScaling")?.Attribute("gapWidth"))).FirstOrDefault(v => v != null) is { } gw ? (long)Math.Round(gw * 100) : null, CatAxis = n.Axes.FirstOrDefault(a => a.Kind == "cat")?.Id, ValAxis = n.Axes.FirstOrDefault(a => a.Kind == "val" && a.Pos == "l")?.Id }; n.Groups.Add(main); var bank = space.Element(Cx + "chartData")?.Elements(Cx + "data").ToList() ?? new();
            foreach (var x in sers)
            {
                var id = (string?)x.Attribute("layoutId"); if (id == "paretoLine") { Pareto(n, main, x, Auto(1)); continue; } if (id != kind) continue;
                var i = main.Series.Count; var src = bank.FirstOrDefault(d => (string?)d.Attribute("id") == (string?)x.Element(Cx + "dataId")?.Attribute("val")) ?? bank.ElementAtOrDefault(i); if (src == null) continue; var sp = x.Element(Cx + "spPr"); var lay = x.Element(Cx + "layoutPr"); var vis = lay?.Element(Cx + "visibility"); var num = src.Elements(Cx + "numDim").FirstOrDefault()?.Element(Cx + "lvl"); var levels = src.Elements(Cx + "strDim").FirstOrDefault(d => (string?)d.Attribute("type") is null or "cat")?.Elements(Cx + "lvl").Select(Texts).ToList();
                var s = new ChartSeries { Idx = i, Name = x.Element(Cx + "tx")?.Element(Cx + "txData")?.Element(Cx + "v")?.Value ?? $"Série {i + 1}", Values = num == null ? new() : Texts(num).Select(Num).ToList(), Format = (string?)num?.Attribute("formatCode"), Cats = levels?.FirstOrDefault(), Fill = ReadFill(sp) ?? Auto(i), Line = sp?.Element(A + "ln") is { } ln ? ReadLine(ln, null) : null, Extra = new ChartExtra() };
                var pts = x.Elements(Cx + "dataPt").Select(d => { var ds = d.Element(Cx + "spPr"); return new ChartPoint { Idx = Int((string?)d.Attribute("idx")) ?? 0, Fill = ReadFill(ds), Line = ds?.Element(A + "ln") is { } dl ? ReadLine(dl, null) : null }; }).OrderBy(q => q.Idx).ToList(); if (pts.Count > 0) s.Points = pts;
                if (x.Element(Cx + "dataLabels") is { } dl0)
                {
                    var on = dl0.Element(Cx + "visibility"); var nf = dl0.Element(Cx + "numFmt"); var lsp = dl0.Element(Cx + "spPr"); bool? Yes(string k) => On(on, k) == true ? true : null;
                    s.Labels = new ChartLabels { Val = Yes("value"), Cat = Yes("categoryName"), Ser = Yes("seriesName"), Pos = (string?)dl0.Attribute("pos"), Sep = dl0.Element(Cx + "separator")?.Value ?? ", ", Format = On(nf, "sourceLinked") == true ? null : (string?)nf?.Attribute("formatCode"), Style = Styled("", dl0.Element(Cx + "txPr"), Look("dataLabel", 1197, small, type is "treemap" or "sunburst" or "funnel" ? "bg1" : null)), Fill = ReadFill(lsp), Line = lsp?.Element(A + "ln") is { } ll ? ReadLine(ll, null) : null };
                    var gone = dl0.Elements(Cx + "dataLabelHidden").Select(q => new ChartLabel { Idx = Int((string?)q.Attribute("idx")) ?? 0, Deleted = true }).ToList(); if (gone.Count > 0) s.Labels.Items = gone; if ((s.Labels.Val ?? s.Labels.Cat ?? s.Labels.Ser) != true) s.Labels = null;
                }
                var x0 = s.Extra;
                switch (type)
                {
                    case "waterfall": x0.Totals = lay?.Element(Cx + "subtotals")?.Elements(Cx + "idx").Select(q => Int((string?)q.Attribute("val")) ?? 0).ToList(); x0.NoConnectors = On(vis, "connectorLines") == false ? true : null; x0.Fills = ReadFill(sp) is { } one ? new() { one, one, one } : new() { Auto(0), Auto(1), Auto(2) }; break;
                    case "treemap" or "sunburst": if (levels is not { Count: > 0 }) return null; x0.Levels = levels; x0.Parents = type == "treemap" ? (string?)lay?.Element(Cx + "parentLabelLayout")?.Attribute("val") ?? "none" : null; x0.Fills = Enumerable.Range(0, Math.Clamp(levels[^1].Where(q => q != "").Distinct().Count(), 1, 500)).Select(Auto).ToList(); break;
                    case "histogram": Bins(s, lay?.Element(Cx + "binning"), lay?.Element(Cx + "aggregation") != null, region.Elements(Cx + "series").Any(q => (string?)q.Attribute("layoutId") == "paretoLine")); break;
                    case "box": x0.Inclusive = (string?)lay?.Element(Cx + "statistics")?.Attribute("quartileMethod") == "inclusive" ? true : null; x0.MeanLine = On(vis, "meanLine") == true ? true : null; x0.MeanMark = On(vis, "meanMarker") == true ? true : null; x0.Inner = On(vis, "nonoutliers") == true ? true : null; x0.Outliers = On(vis, "outliers") != false ? true : null; break;
                }
                main.Series.Add(s);
            }
            if (main.Series.Count == 0 || main.Series.All(s => s.Values.Count == 0)) return null; n.Fidelity = FidelityStatus.Exact; return n;
        }
        finally { _curPart = prev; _chartTx = null; }
    }

    /// <summary>Dans ces graphiques, l'hôte suit les propriétés de fin de paragraphe ; celles par défaut ne servent que si elles sont seules.</summary>
    static XElement? Said(XElement? txPr)
    {
        if (txPr?.Element(A + "p")?.Element(A + "endParaRPr") is not { } end) return txPr; var d = new XElement(A + "defRPr", end.Attributes(), end.Elements()); d.SetAttributeValue("lang", null); return new XElement(txPr.Name, txPr.Element(A + "bodyPr"), new XElement(A + "p", new XElement(A + "pPr", d)));
    }
    static List<string> Texts(XElement l) { var o = Enumerable.Repeat("", (int)Math.Clamp(Int((string?)l.Attribute("ptCount")) ?? 0, 0, 100000)).ToList(); foreach (var p in l.Elements(Cx + "pt")) if ((int?)p.Attribute("idx") is { } i && i >= 0 && i < o.Count) o[i] = p.Value; return o; }
    static string Mix(string c, double mod, double off) { string H(int at) => Math.Clamp((int)Math.Round(int.Parse(c.AsSpan(at, 2), NumberStyles.HexNumber) * mod + 255 * off), 0, 255).ToString("X2"); return H(0) + H(2) + H(4) + "FF"; }
    /// <summary>Couleur automatique : la liste du jeu de couleurs choisi pour le graphique, puis la même liste avec ses variantes.</summary>
    Fill? Palette(XElement? colours, int i)
    {
        var list = colours?.Elements().Where(x => x.Name.Namespace == A).ToList(); if (list is not { Count: > 0 } || (string?)colours!.Attribute("meth") is not ("cycle" or null)) return null; var c = new XElement(list[i % list.Count]); var vary = colours.Elements(Cs + "variation").ToList(); if (vary.Count > 0) c.Add(vary[i / list.Count % vary.Count].Elements()); return ReadFill(new XElement("x", new XElement(A + "solidFill", c)));
    }

    // ---------- Histogramme et Pareto : regroupement des données ----------
    static void Bins(ChartSeries s, XElement? b, bool group, bool sorted)
    {
        var names = new List<string>(); var sums = new List<double>();
        if (b == null)
        {
            var cats = s.Cats ?? s.Values.Select((_, i) => (i + 1).ToString(CultureInfo.InvariantCulture)).ToList();
            for (int i = 0; i < s.Values.Count; i++) { var c = cats.ElementAtOrDefault(i) ?? ""; var k = group ? names.IndexOf(c) : -1; if (k < 0) { names.Add(c); sums.Add(0); k = names.Count - 1; } sums[k] += s.Values[i] ?? 0; }
        }
        else
        {
            var v = s.Values.Where(q => q != null).Select(q => q!.Value).ToList(); if (v.Count == 0) return; double lo = v.Min(), hi = v.Max(), mean = v.Average(), dev = v.Count > 1 ? Math.Sqrt(v.Sum(q => (q - mean) * (q - mean)) / (v.Count - 1)) : 0; double? Lim(string k) => Num((string?)b.Attribute(k)); double? under = Lim("underflow"), over = Lim("overflow"); var left = (string?)b.Attribute("intervalClosed") == "l"; string? K(string k) => (string?)b.Element(Cx + k)?.Attribute("val") ?? b.Element(Cx + k)?.Value;
            double from = under ?? lo, to = over ?? hi, size = Num(K("binSize")) ?? 0; var count = (int)Math.Clamp(Int(K("binCount")) ?? 0, 0, 1000);
            if (count > 0) { var free = Math.Max(1, count - (under != null ? 1 : 0) - (over != null ? 1 : 0)); size = (to - from) / free; count = free; }
            else { if (!(size > 0)) { size = 3.49 * dev / Math.Cbrt(v.Count); if (size > 0) { var e = Math.Pow(10, Math.Floor(Math.Log10(size)) - 1); size = Math.Round(size / e) * e; } } if (!(size > 0)) size = 1; count = (int)Math.Clamp(Math.Ceiling((to - from) / size - 1e-9), 1, 1000); }
            var n = new double[count + 2]; foreach (var q in v) { if (under is { } u && (left ? q < u : q <= u)) n[0]++; else if (over is { } o && (left ? q >= o : q > o)) n[count + 1]++; else { var p = (q - from) / size; n[1 + Math.Clamp((int)(left ? Math.Floor(p + 1e-9) : Math.Ceiling(p - 1e-9) - 1), 0, count - 1)]++; } }
            // les nombres d'un intervalle portent une marque : ils sont écrits dans la langue du module
            string N(double q) => "\u0002" + Fr(q) + "\u0002"; if (under is { } u1) { names.Add((left ? "< " : "≤ ") + N(u1)); sums.Add(n[0]); }
            for (int i = 0; i < count; i++) { double a = from + i * size, z = over is { } o2 && i == count - 1 ? o2 : a + size; names.Add(left ? $"[{N(a)}, {N(z)}{(i == count - 1 && over == null ? "]" : ")")}" : $"{(i == 0 && under == null ? "[" : "(")}{N(a)}, {N(z)}]"); sums.Add(n[i + 1]); }
            if (over is { } o1) { names.Add((left ? "≥ " : "> ") + N(o1)); sums.Add(n[count + 1]); } s.Format = null;
        }
        if (sorted) { var order = Enumerable.Range(0, sums.Count).OrderByDescending(i => sums[i]).ToList(); names = order.Select(i => names[i]).ToList(); sums = order.Select(i => sums[i]).ToList(); }
        s.Cats = names; s.Values = sums.Select(q => (double?)q).ToList();
    }
    void Pareto(ChartNode n, ChartGroup main, XElement x, Fill colour)
    {
        if (main.Series.FirstOrDefault() is not { } s) return; var total = s.Values.Sum(q => q ?? 0); if (total == 0) return; double run = 0; var sp = x.Element(Cx + "spPr"); var ln = sp?.Element(A + "ln"); var line = ln != null ? ReadLine(ln, null) : new Line { W = 28575, Cap = "rnd", Join = "round", Fill = colour }; if (ln != null && line.Fill is NoFill && ln.Element(A + "noFill") == null) line.Fill = colour;
        n.Groups.Add(new ChartGroup { Type = "line", CatAxis = main.CatAxis, ValAxis = (string?)x.Element(Cx + "axisId")?.Attribute("val") ?? "2", Series = { new ChartSeries { Idx = main.Series.Count, Name = x.Element(Cx + "tx")?.Descendants(Cx + "v").FirstOrDefault()?.Value ?? "Pareto", Cats = s.Cats, Values = s.Values.Select(q => (double?)((run += q ?? 0) / total)).ToList(), Format = "0%", Fill = colour, Line = line } } });
    }
}
