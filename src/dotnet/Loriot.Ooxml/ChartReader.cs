// Graphiques (F-007) : données et mise en forme lues dans la partie « chart » ; le dessin est fait élément par élément par @loriot/render.
using System.Globalization;
using System.Xml.Linq;
using Loriot.Model;
using static Loriot.Ooxml.Ns;

namespace Loriot.Ooxml;

internal sealed partial class SlideReader
{
    static string? Val(XElement? e, string n) => (string?)e?.Element(C + n)?.Attribute("val");
    static bool? Flag(XElement? e, string n) => e?.Element(C + n) is { } x ? (string?)x.Attribute("val") is not ("0" or "false") : null;
    static double? Num(string? s) => double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && double.IsFinite(v) ? v : null;
    static long? Int(string? s) => Num(s?.TrimEnd('%')) is { } v ? (long)Math.Round(v) : null;

    XElement? _chartTx; long _chartStyle = 2;

    SceneNode? ReadChart(XElement e, XElement? nv, XElement gd)
    {
        var rid = (string?)gd.Element(C + "chart")?.Attribute(R + "id"); if (rid == null || !_r.Rels(_curPart).TryGetValue(rid, out var rel) || rel.External || _r.Xml(rel.Target)?.Root is not { } space || space.Element(C + "chart") is not { } chart || chart.Element(C + "plotArea") is not { } plot) return null;
        var n = new ChartNode(); Base(n, e, nv, null); if (_r.Bytes(rel.Target) is { } raw) _fpParts.Add(raw); var prev = _curPart; _curPart = rel.Target; _chartTx = space.Element(C + "txPr"); _chartStyle = Int(Val(space, "style") ?? (string?)space.Descendants().FirstOrDefault(x => x.Name.LocalName == "style" && x.Name.Namespace != C)?.Attribute("val")) ?? 2; if (_chartStyle > 100) _chartStyle -= 100;
        try
        {
            var sp = space.Element(C + "spPr"); n.Fill = ReadFill(sp); n.Line = sp?.Element(A + "ln") is { } l0 ? ReadLine(l0, null) : null; if (Flag(space, "roundedCorners") == true) n.Rounded = true; n.Blanks = Val(chart, "dispBlanksAs");
            var pp = plot.Element(C + "spPr"); n.PlotFill = ReadFill(pp); n.PlotLine = pp?.Element(A + "ln") is { } l1 ? ReadLine(l1, null) : null;
            var kinds = plot.Elements().Where(x => x.Name.Namespace == C && x.Name.LocalName.EndsWith("Chart")).ToList(); var total = kinds.Sum(k => k.Elements(C + "ser").Count()); var approx = new List<string>();
            foreach (var k in kinds) if (ReadGroup(k, total, kinds.Count, approx) is { } g) { n.Groups.Add(g); }
            if (n.Groups.Count == 0) return null; if (kinds.FirstOrDefault(k => k.Name.LocalName is "bar3DChart" or "line3DChart" or "area3DChart" or "pie3DChart") is { } solid) n.View3d = ReadView(chart, solid);
            foreach (var a in plot.Elements().Where(x => x.Name.LocalName is "catAx" or "valAx" or "dateAx" or "serAx")) n.Axes.Add(ReadAxis(a));
            var single = total == 1; var auto = chart.Element(C + "autoTitleDeleted"); var t = chart.Element(C + "title");
            // un graphique à une seule série porte le nom de cette série, sauf si l'auteur a retiré le titre
            if (t != null) n.Title = TitleOf(t, single ? n.Groups[0].Series[0].Name : "Titre du graphique", 1.2, true); else if (auto != null && Flag(chart, "autoTitleDeleted") == false && single && n.Groups[0].Series[0].Name.Length > 0) n.Title = new ChartText { Text = StyleText(n.Groups[0].Series[0].Name, null, 1.2, true) };
            if (chart.Element(C + "legend") is { } lg) n.Legend = new ChartLegend { Pos = Val(lg, "legendPos") ?? "r", Style = StyleText("", lg.Element(C + "txPr")), Overlay = Flag(lg, "overlay") == true ? true : null, Hidden = lg.Elements(C + "legendEntry").Where(x => Flag(x, "delete") == true).Select(x => Int(Val(x, "idx")) ?? 0).ToList() is { Count: > 0 } h ? h : null, Box = Manual(lg, n), Fill = ReadFill(lg.Element(C + "spPr")), Line = lg.Element(C + "spPr")?.Element(A + "ln") is { } l2 ? ReadLine(l2, null) : null };
            if (Val(plot.Element(C + "layout")?.Element(C + "manualLayout"), "layoutTarget") == "inner") n.Plot = Manual(plot, n);
            n.Fidelity = approx.Count > 0 ? FidelityStatus.Of("approx", "Graphique : " + string.Join(", ", approx.Distinct())) : FidelityStatus.Of("approx", "Graphique : place du tracé calculée (géométrie de l'hôte non lue)");
            return n;
        }
        finally { _curPart = prev; _chartTx = null; }
    }

    /// <summary>Vue en volume : angles et proportions écrits, sinon les valeurs de départ de l'hôte.</summary>
    ChartView3d ReadView(XElement chart, XElement k)
    {
        var v = chart.Element(C + "view3D"); var pie = k.Name.LocalName == "pie3DChart"; Fill? F(string n) => ReadFill(chart.Element(C + n)?.Element(C + "spPr")); Line? L(string n) => chart.Element(C + n)?.Element(C + "spPr")?.Element(A + "ln") is { } l ? ReadLine(l, null) : null;
        return new ChartView3d { RotX = Num(Val(v, "rotX")) ?? (pie ? 30 : 15), RotY = Num(Val(v, "rotY")) ?? (pie ? 0 : 20), RightAngle = !pie && (Flag(v, "rAngAx") ?? k.Name.LocalName == "bar3DChart") ? true : null, Perspective = Num(Val(v, "perspective")), Height = Num(Val(v, "hPercent")?.TrimEnd('%')), Depth = Num(Val(v, "depthPercent")?.TrimEnd('%')), GapDepth = Num(Val(k, "gapDepth")?.TrimEnd('%')),
            FloorFill = F("floor"), FloorLine = chart.Element(C + "floor")?.Element(C + "spPr") == null ? new Line { W = 9525, Fill = new SolidFill { Color = "868686FF" } } : L("floor"), SideFill = F("sideWall"), SideLine = L("sideWall"), BackFill = F("backWall"), BackLine = L("backWall") };
    }
    /// <summary>Place posée à la main (`manualLayout`), en fractions du graphique.</summary>
    static Box? Manual(XElement e, SceneNode n)
    {
        var m = e.Element(C + "layout")?.Element(C + "manualLayout"); if (m == null || Val(m, "xMode") != "edge" || Val(m, "yMode") != "edge" || Num(Val(m, "x")) is not { } x || Num(Val(m, "y")) is not { } y || Num(Val(m, "w")) is not { } w || Num(Val(m, "h")) is not { } h) return null;
        if (Val(m, "wMode") == "edge") w -= x; if (Val(m, "hMode") == "edge") h -= y; return new Box { X = (long)(x * n.Xfrm.Cx), Y = (long)(y * n.Xfrm.Cy), Cx = (long)(w * n.Xfrm.Cx), Cy = (long)(h * n.Xfrm.Cy) };
    }
    ChartText TitleOf(XElement t, string auto, double big, bool bold)
    {
        var rich = t.Element(C + "tx")?.Element(C + "rich"); var str = Strings(t.Element(C + "tx")); var sp = t.Element(C + "spPr"); if (str is { Count: > 0 }) auto = str[0];
        return new ChartText { Text = rich != null ? StyleRich(rich, t.Element(C + "txPr"), big, bold) : StyleText(auto, t.Element(C + "txPr"), big, bold), Overlay = Flag(t, "overlay") == true ? true : null, Fill = ReadFill(sp), Line = sp?.Element(A + "ln") is { } l ? ReadLine(l, null) : null };
    }

    // ---------- Textes : du plus précis (étiquette, axe) au plus général (graphique) ----------
    XElement Merge(IEnumerable<XElement?> chain, double big, bool bold)
    {
        var o = new XElement(A + "rPr"); var kinds = new HashSet<string>();
        foreach (var p in chain) { if (p == null) continue; foreach (var a in p.Attributes()) if (o.Attribute(a.Name) == null) o.SetAttributeValue(a.Name, a.Value); foreach (var c in p.Elements()) { var k = c.Name.LocalName.EndsWith("Fill") ? "fill" : c.Name.LocalName; if (kinds.Add(k)) o.Add(new XElement(c)); } }
        return o;
    }
    static XElement? Def(XElement? txPr) => txPr?.Element(A + "p")?.Element(A + "pPr")?.Element(A + "defRPr");
    /// <summary>Propriétés du graphique, avec ses valeurs automatiques : 18 points, et un titre plus grand et gras.</summary>
    XElement Base0(double big, bool bold) { var d = new XElement(Def(_chartTx) ?? new XElement(A + "defRPr")); if (d.Attribute("sz") == null) d.SetAttributeValue("sz", 1800); if (big != 1) d.SetAttributeValue("sz", (long)Math.Round((long)d.Attribute("sz")! * big)); if (bold) d.SetAttributeValue("b", "1"); return d; }
    TextBody StyleText(string text, XElement? txPr, double big = 1, bool bold = false)
    {
        var x = new XElement("t", txPr?.Element(A + "bodyPr") is { } b ? new XElement(b) : new XElement(A + "bodyPr"), new XElement(A + "p", new XElement(A + "r", Merge(new[] { Def(txPr), Base0(big, bold) }, big, bold), new XElement(A + "t", text)))); return ReadText(x, null);
    }
    /// <summary>Un texte tapé par l'auteur ne suit pas la taille du graphique : ce qui n'est pas dit vaut 18 points, Arial.</summary>
    static readonly XElement Typed = new(A + "defRPr", new XAttribute("sz", 1800), new XElement(A + "latin", new XAttribute("typeface", "Arial")));
    TextBody StyleRich(XElement rich, XElement? txPr, double big, bool bold)
    {
        var x = new XElement(rich); foreach (var p in x.Elements(A + "p")) foreach (var q in p.Elements().Where(q => q.Name.LocalName is "r" or "fld" or "br")) { var m = Merge(new[] { q.Element(A + "rPr"), p.Element(A + "pPr")?.Element(A + "defRPr"), Def(txPr), Typed }, big, bold); q.Element(A + "rPr")?.Remove(); q.AddFirst(m); }
        return ReadText(x, null);
    }

    // ---------- Données ----------
    static List<string>? Strings(XElement? e)
    {
        if (e == null) return null; if (e.Element(C + "v") is { } v) return new() { v.Value };
        var multi = e.Descendants(C + "multiLvlStrCache").FirstOrDefault(); if (multi != null) { var first = multi.Elements(C + "lvl").FirstOrDefault(); return first == null ? null : Points(first, (int)(Int(Val(multi, "ptCount")) ?? 0)); }
        var c = e.Descendants().FirstOrDefault(x => x.Name.LocalName is "strCache" or "strLit" or "numCache" or "numLit"); return c == null ? null : Points(c, (int)(Int(Val(c, "ptCount")) ?? 0));
    }
    static List<string> Points(XElement c, int n) { var o = Enumerable.Repeat("", Math.Clamp(n, 0, 20000)).ToList(); foreach (var p in c.Elements(C + "pt")) if ((int?)p.Attribute("idx") is { } i && i >= 0 && i < o.Count) o[i] = p.Element(C + "v")?.Value ?? ""; return o; }
    static List<double?> Numbers(XElement? e) => Strings(e)?.Select(Num).ToList() ?? new();
    static string? FormatOf(XElement? e) => e?.Descendants(C + "formatCode").FirstOrDefault()?.Value;

    // ---------- Séries ----------
    Fill AutoFill(long i, long count)
    {
        // couleurs automatiques : les six accents du thème, puis les mêmes plus foncées ou plus claires
        var c = _theme.Resolve($"accent{i % 6 + 1}"); var turn = i / 6; if (turn == 0) return new SolidFill { Color = c };
        var k = turn % 2 == 1 ? 0.6 : 1.3; string H(int at) => Math.Clamp((int)Math.Round(int.Parse(c.AsSpan(at, 2), NumberStyles.HexNumber) * k), 0, 255).ToString("X2"); return new SolidFill { Color = H(0) + H(2) + H(4) + "FF" };
    }
    ChartGroup? ReadGroup(XElement k, int total, int kinds, List<string> approx)
    {
        var name = k.Name.LocalName; var flat = name.Replace("3D", ""); var type = flat switch { "barChart" => "bar", "lineChart" => "line", "areaChart" => "area", "pieChart" or "ofPieChart" => "pie", "doughnutChart" => "doughnut", "scatterChart" => "scatter", "bubbleChart" => "bubble", "radarChart" => "radar", "stockChart" => "stock", "surfaceChart" => "area", _ => null };
        if (type == null) return null; if (flat == "surfaceChart") approx.Add("surface dessinée en aires"); if (flat == "ofPieChart") approx.Add("secteurs de secteur réunis en un seul");
        var g = new ChartGroup { Type = type, Grouping = Val(k, "grouping"), Gap = Int(Val(k, "gapWidth")), Overlap = Int(Val(k, "overlap")), Hole = Int(Val(k, "holeSize")), FirstAngle = Int(Val(k, "firstSliceAng")), Style = Val(k, "scatterStyle") ?? Val(k, "radarStyle"), Scale = Int(Val(k, "bubbleScale")), Shape = name == "bar3DChart" ? Val(k, "shape") ?? "box" : null }; if (type == "bar" && Val(k, "barDir") == "bar") g.Horizontal = true;
        var ax = k.Elements(C + "axId").Select(x => (string?)x.Attribute("val")).ToList(); g.CatAxis = ax.ElementAtOrDefault(0); g.ValAxis = ax.ElementAtOrDefault(1); var vary = Flag(k, "varyColors") ?? true; var sers = k.Elements(C + "ser").ToList(); var pie = type is "pie" or "doughnut"; var markers = Flag(k, "marker") ?? false;
        Line? Ln(XElement? e, long w = 9525) => e == null ? null : e.Element(C + "spPr")?.Element(A + "ln") is { } l ? ReadLine(l, null) : Grey(w);
        g.HighLow = Ln(k.Element(C + "hiLowLines")); g.Drop = Ln(k.Element(C + "dropLines"));
        if (k.Element(C + "upDownBars") is { } ud) { XElement? up = ud.Element(C + "upBars"), dn = ud.Element(C + "downBars"); g.Gap = Int(Val(ud, "gapWidth")) ?? 150; g.Up = ReadFill(up?.Element(C + "spPr")) ?? new SolidFill { Color = "FFFFFFFF" }; g.Down = ReadFill(dn?.Element(C + "spPr")) ?? new SolidFill { Color = "404040FF" }; g.UpDownLine = Ln(up ?? dn); }
        foreach (var x in sers)
        {
            var i = Int(Val(x, "idx")) ?? g.Series.Count; var sp = x.Element(C + "spPr"); var cat = x.Element(C + "cat") ?? x.Element(C + "xVal"); var val = x.Element(C + "val") ?? x.Element(C + "yVal"); var fc = FormatOf(cat);
            var s = new ChartSeries { Idx = i, Name = Strings(x.Element(C + "tx"))?.FirstOrDefault() ?? $"Série {i + 1}", Values = Numbers(val), Format = FormatOf(val), Smooth = Flag(x, "smooth") == true || (x.Element(C + "smooth") == null && type == "scatter" && g.Style is "smooth" or "smoothMarker") ? true : null, Explosion = Int(Val(x, "explosion")), Shape = type == "bar" ? Val(x, "shape") : null };
            if (type is "scatter" or "bubble") { var xs = Strings(cat); s.Xs = xs == null || xs.All(v => Num(v) == null) ? s.Values.Select((_, j) => (double?)(j + 1)).ToList() : xs.Select(Num).ToList(); if (type == "bubble") s.Sizes = Numbers(x.Element(C + "bubbleSize")); }
            else { s.Cats = Strings(cat); if (s.Cats != null && fc != null && fc != "General" && cat!.Descendants().Any(q => q.Name.LocalName is "numCache" or "numLit")) s.Cats = s.Cats.Select(v => "\u0001" + fc + "\u0001" + v).ToList(); }
            var line = type is "line" or "radar" or "scatter" or "stock" && !(type == "radar" && g.Style == "filled"); var colour = AutoFill(i, total);
            s.Fill = ReadFill(sp) ?? (line && type != "radar" ? new NoFill() : colour); if (line && sp?.Elements().Any(q => q.Name.LocalName.EndsWith("Fill")) != true) s.Fill = colour;
            var ln = sp?.Element(A + "ln");
            if (line) { s.Line = ln != null ? ReadLine(ln, null) : new Line { W = 28575, Cap = "rnd", Join = "round" }; if (s.Line.Fill is NoFill && ln?.Element(A + "noFill") == null) s.Line.Fill = colour; if (ln != null && ln.Attribute("w") == null) s.Line.W = 28575; if (type == "stock" && ln == null) s.Line = null; }
            else s.Line = ln != null ? ReadLine(ln, null) : null;
            if (line) { s.Marker = MarkerOf(x.Element(C + "marker"), i, s.Line?.Fill is { } lf and not NoFill ? lf : colour, (type is "line" or "stock" ? markers : type == "radar" ? g.Style == "marker" : g.Style is not ("line" or "smooth")) && x.Element(C + "marker") == null); if (s.Marker != null && ln?.Element(A + "noFill") != null && (long?)ln.Attribute("w") is { } mw && x.Element(C + "marker")?.Element(C + "spPr") == null) s.Marker.Line = new Line { W = mw, Fill = s.Marker.Fill is NoFill ? colour : s.Marker.Fill }; }
            var pts = new List<ChartPoint>(); foreach (var d in x.Elements(C + "dPt")) { var ds = d.Element(C + "spPr"); pts.Add(new ChartPoint { Idx = Int(Val(d, "idx")) ?? 0, Fill = ReadFill(ds), Line = ds?.Element(A + "ln") is { } dl ? ReadLine(dl, null) : null, Explosion = Int(Val(d, "explosion")), Marker = d.Element(C + "marker") is { } dm ? MarkerOf(dm, i, colour, false) : null }); }
            // barre négative : sans avis contraire, l'hôte la vide et l'entoure de noir
            if (type == "bar" && Flag(x, "invertIfNegative") != false && s.Fill is SolidFill) for (int j = 0; j < s.Values.Count; j++) if (s.Values[j] < 0 && pts.All(q => q.Idx != j)) pts.Add(new ChartPoint { Idx = j, Fill = new SolidFill { Color = "FFFFFFFF" }, Line = s.Line ?? new Line { W = 9525, Fill = new SolidFill { Color = "000000FF" } } });
            if (vary && (pie || (sers.Count == 1 && total == 1 && type is "bar" or "bubble" or "line"))) for (int j = 0; j < s.Values.Count; j++) { var p = pts.FirstOrDefault(q => q.Idx == j); if (p?.Fill == null && ReadFill(sp) == null && type != "line") { if (p == null) pts.Add(p = new ChartPoint { Idx = j }); p.Fill = AutoFill(j, s.Values.Count); } }
            if (pts.Count > 0) s.Points = pts.OrderBy(q => q.Idx).ToList();
            s.Labels = LabelsOf(x.Element(C + "dLbls") ?? k.Element(C + "dLbls"));
            s.Trends = x.Elements(C + "trendline").Select(t => new ChartTrend { Type = Val(t, "trendlineType") ?? "linear", Order = Int(Val(t, "order")), Period = Int(Val(t, "period")), Forward = Num(Val(t, "forward")), Backward = Num(Val(t, "backward")), Line = t.Element(C + "spPr")?.Element(A + "ln") is { } tl ? ReadLine(tl, null) : Grey(19050) }).ToList() is { Count: > 0 } tr ? tr : null;
            s.Errors = x.Elements(C + "errBars").Select(t => new ChartErrors { Dir = Val(t, "errDir") ?? "y", Type = Val(t, "errBarType") ?? "both", Kind = Val(t, "errValType") ?? "fixedVal", Value = Num(Val(t, "val")) ?? 0, NoCap = Flag(t, "noEndCap") == true ? true : null, Plus = t.Element(C + "plus") is { } pl ? Numbers(pl) : null, Minus = t.Element(C + "minus") is { } mi ? Numbers(mi) : null, Line = t.Element(C + "spPr")?.Element(A + "ln") is { } tl ? ReadLine(tl, null) : Grey(9525) }).ToList() is { Count: > 0 } er ? er : null;
            g.Series.Add(s);
        }
        return g.Series.Count == 0 ? null : g;
    }
    /// <summary>Trait automatique (axes, quadrillages) : la couleur du texte.</summary>
    Line Grey(long w) => new() { W = w, Fill = new SolidFill { Color = _theme.Resolve("tx1") } };
    static readonly string[] Shapes0 = { "diamond", "square", "triangle", "x", "star", "circle", "plus", "dot", "dash" };
    ChartMarker? MarkerOf(XElement? m, long i, Fill colour, bool auto)
    {
        if (m == null && !auto) return null; var sy = Val(m, "symbol"); if (sy == "none") return null; var sp = m?.Element(C + "spPr"); var ln = sp?.Element(A + "ln");
        var k = new ChartMarker { Symbol = sy is null or "auto" ? Shapes0[i % 9] : sy, Size = Int(Val(m, "size")) ?? (sy is null or "auto" ? 7 : 5), Fill = ReadFill(sp) ?? colour, Line = ln != null ? ReadLine(ln, null) : new Line { W = 9525, Fill = colour } }; if (k.Symbol is "x" or "star" or "plus") k.Fill = new NoFill(); return k;
    }
    ChartLabels? LabelsOf(XElement? d)
    {
        if (d == null || Flag(d, "delete") == true) return null; bool? On(XElement q, string k) => Flag(q, k) == true ? true : null;
        var l = new ChartLabels { Val = On(d, "showVal"), Cat = On(d, "showCatName"), Ser = On(d, "showSerName"), Pct = On(d, "showPercent"), Key = On(d, "showLegendKey"), Pos = Val(d, "dLblPos"), Sep = d.Element(C + "separator")?.Value ?? "; ", Format = (string?)d.Element(C + "numFmt")?.Attribute("sourceLinked") is "1" or "true" ? null : (string?)d.Element(C + "numFmt")?.Attribute("formatCode"), Style = StyleText("", d.Element(C + "txPr")), Fill = ReadFill(d.Element(C + "spPr")), Line = d.Element(C + "spPr")?.Element(A + "ln") is { } ln ? ReadLine(ln, null) : null };
        var items = d.Elements(C + "dLbl").Select(q => { var m = q.Element(C + "layout")?.Element(C + "manualLayout"); var rich = q.Element(C + "tx")?.Element(C + "rich"); return new ChartLabel { Idx = Int(Val(q, "idx")) ?? 0, Deleted = Flag(q, "delete") == true ? true : null, Pos = Val(q, "dLblPos"), Dx = Num(Val(m, "x")), Dy = Num(Val(m, "y")), Text = rich != null ? StyleRich(rich, q.Element(C + "txPr") ?? d.Element(C + "txPr"), 1, false) : null }; }).ToList(); if (items.Count > 0) l.Items = items;
        return (l.Val ?? l.Cat ?? l.Ser ?? l.Pct) == true || items.Any(q => q.Text != null) ? l : null;
    }
    ChartAxis ReadAxis(XElement a)
    {
        var sc = a.Element(C + "scaling"); var sp = a.Element(C + "spPr"); var ln = sp?.Element(A + "ln"); Line? Grid(string k) => a.Element(C + k) is not { } g ? null : g.Element(C + "spPr")?.Element(A + "ln") is { } gl ? ReadLine(gl, null) : Grey(9525);
        var x = new ChartAxis { Id = Val(a, "axId") ?? "", Kind = a.Name.LocalName switch { "catAx" => "cat", "dateAx" => "date", "serAx" => "ser", _ => "val" }, Pos = Val(a, "axPos") ?? "l", Cross = Val(a, "crossAx"), Deleted = Flag(a, "delete") == true ? true : null, Reverse = Val(sc, "orientation") == "maxMin" ? true : null, Min = Num(Val(sc, "min")), Max = Num(Val(sc, "max")), Log = Num(Val(sc, "logBase")), Major = Num(Val(a, "majorUnit")), Minor = Num(Val(a, "minorUnit")), Crosses = Val(a, "crosses"), CrossesAt = Num(Val(a, "crossesAt")), Between = Val(a, "crossBetween") switch { "midCat" => false, "between" => true, _ => null },
            Line = ln != null ? ReadLine(ln, null) : Grey(9525), Grid = Grid("majorGridlines"), MinorGrid = Grid("minorGridlines"), Tick = Val(a, "majorTickMark") ?? "cross", MinorTick = Val(a, "minorTickMark") ?? "cross", Labels = Val(a, "tickLblPos") ?? "nextTo", Format = (string?)a.Element(C + "numFmt")?.Attribute("sourceLinked") is "1" or "true" ? null : (string?)a.Element(C + "numFmt")?.Attribute("formatCode"), Style = StyleText("", a.Element(C + "txPr")), Skip = Int(Val(a, "tickLblSkip")) };
        if (a.Element(C + "title") is { } t) x.Title = TitleOf(t, "Titre de l'axe", 1, true); return x;
    }
}
