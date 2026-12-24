using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace Loriot.HostBridge;

/// <summary>
/// Lecture du modèle objet de l'hôte en appels courts (chaque propriété = un aller-retour hors processus, rendu à la
/// boucle de messages de l'hôte entre deux appels). Noms des membres : référence publique du modèle objet PowerPoint.
/// </summary>
public sealed class OmReader
{
    private readonly IComInvoker _c;
    public OmReader(IComInvoker c) { _c = c; }

    private object? G(object o, string p, params object[] a) => _c.Get(o, p, a);
    private T V<T>(object o, string p, T fallback)
    {
        try { var v = _c.Get(o, p); return v == null ? fallback : (T)Convert.ChangeType(v, typeof(T), CultureInfo.InvariantCulture); }
        catch (Exception e) when (e is not OperationCanceledException) { return fallback; }
    }
    private static bool MsoTrue(object? v) => v switch { bool b => b, int i => i != 0, short s => s != 0, _ => false };

    public object? FindPresentation(object app, string fullName)
    {
        var pres = G(app, "Presentations")!;
        var n = Convert.ToInt32(G(pres, "Count"), CultureInfo.InvariantCulture);
        for (var i = 1; i <= n; i++)
        {
            var p = _c.Call(pres, "Item", i)!;
            if (string.Equals((string?)G(p, "FullName"), fullName, StringComparison.OrdinalIgnoreCase)) return p;
            _c.Release(p);
        }
        return null;
    }

    public OmSnapshot Read(object app, object presentation, IReadOnlyCollection<long>? only, CancellationToken ct)
    {
        var setup = G(presentation, "PageSetup")!;
        var slides = G(presentation, "Slides")!;
        var count = Convert.ToInt32(G(slides, "Count"), CultureInfo.InvariantCulture);
        var list = new List<OmSlide>();
        for (var i = 1; i <= count; i++)
        {
            ct.ThrowIfCancellationRequested();
            var s = _c.Call(slides, "Item", i)!;
            try
            {
                var id = V(s, "SlideID", 0L);
                if (only != null && !only.Contains(id)) continue;
                list.Add(ReadSlide(s, id, i));
            }
            finally { _c.Release(s); }
        }
        return new OmSnapshot(V(app, "Build", ""), V(presentation, "FullName", ""), V(setup, "SlideWidth", 0.0), V(setup, "SlideHeight", 0.0), list);
    }

    private OmSlide ReadSlide(object s, long id, int index)
    {
        var tr = G(s, "SlideShowTransition")!;
        var hidden = MsoTrue(G(tr, "Hidden"));
        var transition = new OmTransition(V(tr, "EntryEffect", 0), V(tr, "Duration", 0.0), MsoTrue(G(tr, "AdvanceOnClick")), MsoTrue(G(tr, "AdvanceOnTime")), V(tr, "AdvanceTime", 0.0));
        var shapes = G(s, "Shapes")!;
        var title = "";
        try { if (MsoTrue(G(shapes, "HasTitle"))) title = (string?)G(G(G(G(shapes, "Title")!, "TextFrame")!, "TextRange")!, "Text") ?? ""; } catch (Exception e) when (e is not OperationCanceledException) { }
        var n = Convert.ToInt32(G(shapes, "Count"), CultureInfo.InvariantCulture);
        var outShapes = new List<OmShape>();
        for (var k = 1; k <= n; k++)
        {
            var sh = _c.Call(shapes, "Item", k)!;
            try { outShapes.Add(ReadShape(sh)); } finally { _c.Release(sh); }
        }
        var tl = G(s, "TimeLine")!;
        var main = ReadSequence(G(tl, "MainSequence")!, null);
        var inter = new List<IReadOnlyList<OmEffect>>();
        var iseq = G(tl, "InteractiveSequences")!;
        var ni = Convert.ToInt32(G(iseq, "Count"), CultureInfo.InvariantCulture);
        for (var k = 1; k <= ni; k++) inter.Add(ReadSequence(_c.Call(iseq, "Item", k)!, true));
        return new OmSlide(id, index, hidden, title, outShapes, main, inter, transition);
    }

    private OmShape ReadShape(object sh)
    {
        var box = new OmBox(V(sh, "Left", 0.0), V(sh, "Top", 0.0), V(sh, "Width", 0.0), V(sh, "Height", 0.0));
        bool? deco = null;
        try { deco = MsoTrue(G(sh, "Decorative")); } catch (Exception e) when (e is not OperationCanceledException) { } // build récent seulement (I-19)
        int? ph = null;
        if (V(sh, "Type", 0) == 14) try { ph = V(G(sh, "PlaceholderFormat")!, "Type", 0); } catch (Exception e) when (e is not OperationCanceledException) { }
        var hasText = MsoTrue(G(sh, "HasTextFrame")); var lines = new List<OmTextLine>(); if (hasText) hasText = ReadLines(sh, lines);
        return new OmShape(V(sh, "Id", 0), V(sh, "Name", ""), V(sh, "ZOrderPosition", 0), box, V(sh, "Rotation", 0.0), MsoTrue(G(sh, "Visible")),
            V(sh, "AlternativeText", ""), deco, hasText, lines, ph, Flip(sh), ReadParts(sh, box), ReadChart(sh));
    }
    private bool Flip(object sh) { try { return MsoTrue(G(sh, "VerticalFlip")); } catch (Exception e) when (e is not OperationCanceledException) { return false; } }

    /// <summary>Lignes des formes contenues dans un groupe ou un diagramme SmartArt.</summary>
    private List<OmPart>? ReadParts(object sh, OmBox box)
    {
        try
        {
            var group = V(sh, "Type", 0) == 6; var smart = false; if (!group) try { smart = MsoTrue(G(sh, "HasSmartArt")); } catch (Exception e) when (e is not OperationCanceledException) { }
            if (!group && !smart) return null;
            var items = G(sh, "GroupItems")!; var n = Convert.ToInt32(G(items, "Count"), CultureInfo.InvariantCulture); var id = V(sh, "Id", 0); var parts = new List<OmPart>();
            for (var k = 1; k <= n; k++)
            {
                var it = _c.Call(items, "Item", k)!;
                try
                {
                    if (!MsoTrue(G(it, "HasTextFrame")) || !MsoTrue(G(G(it, "TextFrame2")!, "HasText"))) continue;
                    var l = new List<OmTextLine>(); ReadLines(it, l); if (l.Count == 0) continue;
                    // les lignes d'un diagramme sont données par rapport à son cadre, celles d'un groupe par rapport à la diapositive
                    double dx = smart ? box.Left : 0, dy = smart ? box.Top : 0;
                    parts.Add(new OmPart(smart ? $"{id}d{k}" : V(it, "Id", 0).ToString(CultureInfo.InvariantCulture), new OmBox(V(it, "Left", 0.0) - dx, V(it, "Top", 0.0) - dy, V(it, "Width", 0.0), V(it, "Height", 0.0)), V(it, "Rotation", 0.0), Flip(it), l));
                }
                catch (Exception e) when (e is not OperationCanceledException) { }   // une forme illisible garde la mise en page du navigateur
                finally { _c.Release(it); }
            }
            return parts;
        }
        catch (Exception e) when (e is not OperationCanceledException) { return null; }
    }

    private OmChart? ReadChart(object sh)
    {
        try
        {
            if (!MsoTrue(G(sh, "HasChart"))) return null; var c = G(sh, "Chart")!; const double edge = 4;   // les places sont comptées depuis l'intérieur du cadre
            T? Try<T>(Func<T?> f) { try { return f(); } catch (Exception e) when (e is not OperationCanceledException) { return default; } }
            OmBox Box(object o, string p = "") => new(V(o, p + "Left", 0.0) + edge, V(o, p + "Top", 0.0) + edge, V(o, p + "Width", 0.0), V(o, p + "Height", 0.0));
            var plot = Try(() => Box(G(c, "PlotArea")!, "Inside")); if (plot == null || plot.Width <= 0 || plot.Height <= 0) return null; var axes = new List<OmChartAxis>();
            for (var g = 1; g <= 2; g++) for (var t = 1; t <= 2; t++)
            {
                int tt = t, gg = g; if (!Try(() => MsoTrue(G(c, "HasAxis", tt, gg)))) continue; var a = Try(() => _c.Call(c, "Axes", tt, gg)); if (a == null) continue;
                double? N(string p) => Try<double?>(() => G(a, p) is { } v ? Convert.ToDouble(v, CultureInfo.InvariantCulture) : null);
                axes.Add(new OmChartAxis(t, g, N("MinimumScale"), N("MaximumScale"), N("MajorUnit"), Try(() => MsoTrue(G(a, "HasTitle")) ? Box(G(a, "AxisTitle")!) : null)));
            }
            return new OmChart(plot, Try(() => MsoTrue(G(c, "HasTitle")) ? Box(G(c, "ChartTitle")!) : null), Try(() => MsoTrue(G(c, "HasLegend")) ? Box(G(c, "Legend")!) : null), axes);
        }
        catch (Exception e) when (e is not OperationCanceledException) { return null; }
    }

    private bool ReadLines(object sh, List<OmTextLine> lines)
    {
        var hasText = true;
        try
        {
            var tr = G(G(sh, "TextFrame2")!, "TextRange")!;
            // Débuts des paragraphes (indices 1-based du modèle objet) pour rattacher chaque ligne à son paragraphe.
            var paras = G(tr, "Paragraphs")!;
            var np = V(paras, "Count", 0);
            var starts = new List<int>();
            for (var p = 1; p <= np; p++) starts.Add(V(G(tr, "Paragraphs", p, 1)!, "Start", 1));
            var ln = G(tr, "Lines")!;
            var nl = V(ln, "Count", 0);
            for (var l = 1; l <= nl; l++)
            {
                var line = G(tr, "Lines", l, 1)!;
                var start = V(line, "Start", 1);
                var pi = Math.Max(0, starts.FindLastIndex(x => x <= start));
                lines.Add(new OmTextLine(pi, start - (starts.Count > 0 ? starts[pi] : 1), V(line, "Length", 0),
                    new OmBox(V(line, "BoundLeft", 0.0), V(line, "BoundTop", 0.0), V(line, "BoundWidth", 0.0), V(line, "BoundHeight", 0.0))));
                _c.Release(line);
            }
        }
        catch (Exception e) when (e is not OperationCanceledException) { hasText = lines.Count > 0; }
        return hasText;
    }

    private List<OmEffect> ReadSequence(object seq, bool? interactive)
    {
        var res = new List<OmEffect>();
        var n = Convert.ToInt32(G(seq, "Count"), CultureInfo.InvariantCulture);
        for (var i = 1; i <= n; i++)
        {
            var e = _c.Call(seq, "Item", i)!;
            try
            {
                var timing = G(e, "Timing")!;
                int? trig = null;
                if (interactive == true) try { trig = V(G(timing, "TriggerShape")!, "Id", 0); } catch (Exception x) when (x is not OperationCanceledException) { }
                int? para = null;
                try { var p = V(e, "Paragraph", 0); if (p > 0) para = p - 1; } catch (Exception x) when (x is not OperationCanceledException) { }
                res.Add(new OmEffect(i - 1, V(G(e, "Shape")!, "Id", 0), V(e, "EffectType", 0), V(e, "DisplayName", ""), V(timing, "TriggerType", 0),
                    V(timing, "TriggerDelayTime", 0.0), V(timing, "Duration", 0.0), V(timing, "RepeatCount", 1.0), MsoTrue(G(e, "Exit")), para, trig));
            }
            finally { _c.Release(e); }
        }
        return res;
    }

    /// <summary>Empreinte légère N2 d'une diapositive (~5 + 6 × formes appels courts, §1.9).</summary>
    public LightFingerprint Light(object presentation, long slideId)
    {
        var s = _c.Call(G(presentation, "Slides")!, "FindBySlideID", (int)slideId)!;
        var sb = new StringBuilder();
        var shapes = G(s, "Shapes")!;
        var n = V(shapes, "Count", 0);
        sb.Append(n).Append('|');
        for (var k = 1; k <= n; k++)
        {
            var sh = _c.Call(shapes, "Item", k)!;
            sb.Append(V(sh, "Id", 0)).Append(':').Append(V(sh, "Left", 0.0).ToString("R", CultureInfo.InvariantCulture)).Append(',')
              .Append(V(sh, "Top", 0.0).ToString("R", CultureInfo.InvariantCulture)).Append(',').Append(V(sh, "Width", 0.0).ToString("R", CultureInfo.InvariantCulture))
              .Append(',').Append(V(sh, "Height", 0.0).ToString("R", CultureInfo.InvariantCulture)).Append(',').Append(V(sh, "Rotation", 0.0).ToString("R", CultureInfo.InvariantCulture));
            if (MsoTrue(G(sh, "HasTextFrame")))
                try { var t = (string?)G(G(G(sh, "TextFrame")!, "TextRange")!, "Text") ?? ""; sb.Append(',').Append(t.Length).Append(',').Append(Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(t)))[..8]); }
                catch (Exception e) when (e is not OperationCanceledException) { }
            sb.Append(';');
            _c.Release(sh);
        }
        var tl = G(s, "TimeLine")!;
        sb.Append(V(G(tl, "MainSequence")!, "Count", 0)).Append('|').Append(V(G(tl, "InteractiveSequences")!, "Count", 0)).Append('|')
          .Append(V(G(s, "SlideShowTransition")!, "EntryEffect", 0));
        _c.Release(s);
        return new LightFingerprint(slideId, Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(sb.ToString())))[..16].ToLowerInvariant());
    }
}
