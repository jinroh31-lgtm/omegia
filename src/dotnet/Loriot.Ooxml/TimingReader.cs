// Lecture de p:timing (annexe §3.1) et de p:transition (§2.1) vers la vue sémantique du modèle.
// Le fichier fait foi pour la structure de minutage (I-01). L'arbre complet est conservé dans timing.raw.
using System.Globalization;
using System.Text.Json.Nodes;
using System.Xml.Linq;
using Loriot.Model;
using static Loriot.Ooxml.Ns;

namespace Loriot.Ooxml;

internal sealed class TimingReader
{
    readonly SlideReader _s; readonly string _key;
    readonly Dictionary<(string spid, string grp), XElement> _bld = new();
    public TimingReader(SlideReader s, string key) { _s = s; _key = key; }

    public SlideTiming Read(XElement timing)
    {
        var t = new SlideTiming { Raw = new JsonObject { ["xml"] = timing.ToString(SaveOptions.DisableFormatting) } };
        foreach (var b in timing.Element(P + "bldLst")?.Elements(P + "bldP") ?? Enumerable.Empty<XElement>())
            _bld[((string?)b.Attribute("spid") ?? "", (string?)b.Attribute("grpId") ?? "0")] = b;
        var root = timing.Element(P + "tnLst")?.Element(P + "par")?.Element(P + "cTn");
        foreach (var seq in root?.Element(P + "childTnLst")?.Elements(P + "seq") ?? Enumerable.Empty<XElement>())
        {
            var ctn = seq.Element(P + "cTn"); var nodeType = (string?)ctn?.Attribute("nodeType");
            if (nodeType == "mainSeq")
            {
                int k = 0;
                foreach (var clickPar in ctn!.Element(P + "childTnLst")?.Elements(P + "par") ?? Enumerable.Empty<XElement>())
                {
                    var step = new Step { Index = k++ };
                    step.Effects.AddRange(EffectsOf(clickPar));
                    if (step.Effects.Count > 0) t.Main.Add(step);
                }
                if (t.Main.Count > 0 && t.Main[0].Effects[0].Start != "onClick") t.FirstStepAutomatic = true;
            }
            else if (nodeType == "interactiveSeq")
            {
                var cond = ctn!.Element(P + "stCondLst")?.Elements(P + "cond").FirstOrDefault();
                var spid = (string?)cond?.Descendants(P + "spTgt").FirstOrDefault()?.Attribute("spid");
                var bmk = ctn.Descendants(P14 + "bmkTgt").FirstOrDefault() ?? cond?.Descendants().FirstOrDefault(x => x.Name.LocalName == "bmkTgt");
                var iseq = new InteractiveSequence { Id = $"seq{(string?)ctn.Attribute("id") ?? "0"}" };
                if ((string?)cond?.Attribute("evt") == "onMediaBookmark" || bmk != null)
                    iseq.Trigger = new Trigger { Kind = "mediaBookmark", Media = _s.Id((string?)bmk?.Attribute("spid") ?? spid ?? "0"), Bookmark = (string?)bmk?.Attribute("bmkName") ?? "" };
                else iseq.Trigger = new Trigger { Kind = "shapeClick", Shape = _s.Id(spid ?? "0") };
                foreach (var clickPar in ctn.Element(P + "childTnLst")?.Elements(P + "par") ?? Enumerable.Empty<XElement>()) iseq.Effects.AddRange(EffectsOf(clickPar));
                if (iseq.Effects.Count > 0) t.Interactive.Add(iseq);
            }
        }
        return t;
    }

    IEnumerable<Effect> EffectsOf(XElement clickPar)
    {
        foreach (var group in clickPar.Element(P + "cTn")?.Element(P + "childTnLst")?.Elements(P + "par") ?? Enumerable.Empty<XElement>())
            foreach (var ep in group.Element(P + "cTn")?.Element(P + "childTnLst")?.Elements(P + "par") ?? Enumerable.Empty<XElement>())
            {
                var e = ReadEffect(ep); if (e != null) yield return e;
            }
    }

    Effect? ReadEffect(XElement par)
    {
        var c = par.Element(P + "cTn"); if (c == null) return null;
        var e = new Effect { Id = $"{_key}/e{(string?)c.Attribute("id") ?? "0"}", Kind = "generic" };
        var pc = (string?)c.Attribute("presetClass");
        e.Cls = pc switch { "entr" => "entr", "exit" => "exit", "emph" => "emph", "path" => "path", "verb" => "verb", "mediacall" => "media", _ => "emph" };
        e.Source = new EffectSource { PresetClass = pc, PresetId = (long?)c.Attribute("presetID"), PresetSubtype = (long?)c.Attribute("presetSubtype") };
        e.Start = (string?)c.Attribute("nodeType") switch { "withEffect" => "withPrevious", "afterEffect" => "afterPrevious", _ => "onClick" };
        e.DelayMs = Delay(c);
        e.Accel = (long?)c.Attribute("accel") ?? 0; e.Decel = (long?)c.Attribute("decel") ?? 0;
        var bounce = c.Attribute(P14 + "presetBounceEnd"); if (bounce != null) e.BounceEnd = (long)bounce;
        e.Speed = (long?)c.Attribute("spd") ?? 100000;
        if ((string?)c.Attribute("autoRev") is "1" or "true") e.AutoReverse = true;
        if ((string?)c.Attribute("fill") is null or "remove") e.Rewind = true; // sans « hold », l'objet retrouve son état
        e.Restart = (string?)c.Attribute("restart") ?? "always";
        var rc = (string?)c.Attribute("repeatCount"); var rd = (string?)c.Attribute("repeatDur");
        if (rc == "indefinite") e.Repeat = new Repeat { Indefinite = true };
        else if (rc != null && long.TryParse(rc, out var rcv) && rcv != 1000) e.Repeat = new Repeat { Count = rcv };
        if (rd != null) { e.Repeat ??= new Repeat(); if (rd == "indefinite") e.Repeat.UntilEndOfSlide = true; else if (long.TryParse(rd, out var rdv)) e.Repeat.DurMs = rdv; }
        if (c.Element(P + "endCondLst")?.Descendants(P + "cond").Any(x => (string?)x.Attribute("evt") == "onNext") == true) { e.Repeat ??= new Repeat(); e.Repeat.UntilNextClick = true; }
        var it = c.Element(P + "iterate");
        if (it != null)
        {
            var d = new IterateDelay();
            if (it.Element(P + "tmPct") is { } tp) d.Pct = (long?)tp.Attribute("val") ?? 0; else if (it.Element(P + "tmAbs") is { } ta) d.Ms = Ms((string?)ta.Attribute("val")); else d.Pct = 10000;
            e.Iterate = new Iterate { Unit = (string?)it.Attribute("type") ?? "el", Backwards = (string?)it.Attribute("backwards") is "1" or "true", Delay = d };
        }
        if ((string?)c.Attribute("afterEffect") is "1" or "true") e.After = new After { Kind = "dim" };
        // son d'effet
        var snd = c.Element(P + "subTnLst")?.Descendants(P + "audio").FirstOrDefault();
        if (snd?.Descendants(P + "sndTgt").FirstOrDefault() is { } tgt) e.Sound = new EffectSound { Media = _s.SoundOf(tgt), Builtin = (string?)tgt.Attribute("name"), StopPrevious = false };
        // comportements
        string? spid = null; long[]? para = null; _part = null;
        foreach (var b in c.Element(P + "childTnLst")?.Elements() ?? Enumerable.Empty<XElement>())
        {
            var beh = ReadBehavior(b, e, ref spid, ref para);
            if (beh != null) e.Behaviors.Add(beh);
        }
        e.Target = new EffectTarget { Node = _s.Id(spid ?? "0") + (_part is { Length: > 0 } ? "#" + _part : "") };
        if (para != null) e.Target.Text = new TextTarget { Paragraphs = para };
        var grp = (string?)c.Attribute("grpId") ?? "0";
        if (spid != null && _bld.TryGetValue((spid, grp), out var bld))
        {
            var build = (string?)bld.Attribute("build");
            e.Build = new Build { Level = build == "p" ? 1 : 0, AnimateBackground = (string?)bld.Attribute("animBg") is "1" or "true", Reverse = (string?)bld.Attribute("rev") is "1" or "true" };
            if ((string?)bld.Attribute("autoUpdateAnimBg") is { } aa) { }
        }
        e.DurMs = e.Behaviors.Count == 0 ? Ms((string?)c.Attribute("dur")) : e.Behaviors.Max(x => x.BeginMs + x.DurMs * (x.AutoRev ? 2 : 1) * (x.RepeatCount ?? 1000) / 1000);
        if (e.Cls == "path" && e.Behaviors.OfType<MotionBehavior>().FirstOrDefault() is { } mb) e.Options["path"] = JsonValue.Create(PathString(mb.Path));
        return e;
    }
    static string PathString(List<PathCommand> p) => string.Join(" ", p.Select(c => c.Op + (c.Args.Length > 0 ? " " + string.Join(" ", c.Args.Select(a => (a / 100000.0).ToString("0.#####", CultureInfo.InvariantCulture))) : ""))) + " E";

    static long Delay(XElement cTn)
    {
        var d = (string?)cTn.Element(P + "stCondLst")?.Elements(P + "cond").FirstOrDefault()?.Attribute("delay");
        return d == null || d == "indefinite" ? 0 : Ms(d);
    }
    static long Ms(string? s) => s == null || s == "indefinite" ? 0 : long.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? v : 0;

    Behavior? ReadBehavior(XElement b, Effect e, ref string? spid, ref long[]? para)
    {
        var cb = b.Element(P + "cBhvr");
        Behavior? r = b.Name.LocalName switch
        {
            "set" => new SetBehavior { To = (b.Element(P + "to")?.Element(P + "clrVal") is { } cv ? _s.ColorOf(cv) : null) ?? (string?)b.Element(P + "to")?.Element(P + "strVal")?.Attribute("val") ?? (string?)b.Element(P + "to")?.Element(P + "fltVal")?.Attribute("val") ?? "" },
            "anim" => ReadAnim(b),
            "animEffect" => new FilterBehavior { Filter = (string?)b.Attribute("filter") ?? "fade", Reveal = (string?)b.Attribute("transition") != "out", Params = (string?)b.Attribute("prLst") },
            "animMotion" => new MotionBehavior { Path = Loriot.Ooxml.MotionPath.Parse((string?)b.Attribute("path") ?? ""), Origin = (string?)b.Attribute("origin") ?? "layout", PathEditMode = (string?)b.Attribute("pathEditMode"), RotateWithPath = (string?)b.Attribute("rAng") is { } ra && ra != "0" },
            "animScale" => new ScaleBehavior { By = Pt(b.Element(P + "by")), From = Pt(b.Element(P + "from")), To = Pt(b.Element(P + "to")) },
            "animRot" => new RotateBehavior { By = (long?)b.Attribute("by"), From = (long?)b.Attribute("from"), To = (long?)b.Attribute("to") },
            "animClr" => new ColorBehavior { Space = (string?)b.Attribute("clrSpc") ?? "rgb", To = _s.ColorOf(b.Element(P + "to")), From = _s.ColorOf(b.Element(P + "from")), By = ColorBy(b.Element(P + "by")), Ccw = (string?)b.Attribute("dir") == "ccw" ? true : null },
            "cmd" => new CommandBehavior { CmdType = (string?)b.Attribute("type") ?? "verb", Cmd = (string?)b.Attribute("cmd") ?? "" },
            "audio" or "video" => null,
            _ => null,
        };
        if (r == null)
        {
            if (b.Name.LocalName is not ("audio" or "video"))
                _s.Diag("warning", "unknown-behavior", $"Comportement d'animation inconnu « {b.Name.LocalName} » (effet {e.Id})", e.Id, null);
            return null;
        }
        if (cb != null)
        {
            var ctn = cb.Element(P + "cTn");
            r.DurMs = Ms((string?)ctn?.Attribute("dur")); r.BeginMs = ctn != null ? Delay(ctn) : 0;
            r.Accel = (long?)ctn?.Attribute("accel") ?? 0; r.Decel = (long?)ctn?.Attribute("decel") ?? 0;
            r.TimeFilter = ReadTimeFilter((string?)ctn?.Attribute("tmFilter"));
            r.AutoRev = (string?)ctn?.Attribute("autoRev") is "1" or "true";
            if ((string?)ctn?.Attribute("repeatCount") is { } rc && long.TryParse(rc, out var rcv) && rcv != 1000) r.RepeatCount = rcv;
            r.Fill = (string?)ctn?.Attribute("fill") ?? "remove"; // SMIL : sans « hold », la valeur retombe à la fin
            r.Additive = (string?)cb.Attribute("additive") ?? "base"; r.Accumulate = (string?)cb.Attribute("accumulate") ?? "none";
            var attr = cb.Element(P + "attrNameLst")?.Elements(P + "attrName").Select(x => x.Value.Trim()).FirstOrDefault();
            if (attr != null && attr.StartsWith("fillcolor", StringComparison.OrdinalIgnoreCase)) attr = "fillcolor";
            if (attr != null) { if (r is SetBehavior s) s.Attr = attr; else if (r is PropertyBehavior pb) pb.Attr = attr; else if (r is ColorBehavior cbh) cbh.Attr = attr; }
            var sp = cb.Element(P + "tgtEl")?.Element(P + "spTgt");
            if (sp != null)
            {
                spid ??= (string?)sp.Attribute("spid");
                var prg = sp.Element(P + "txEl")?.Element(P + "pRg");
                if (prg != null) para ??= new[] { (long?)prg.Attribute("st") ?? 0, (long?)prg.Attribute("end") ?? 0 };
                if (sp.Element(P + "graphicEl") is { } ge) _part ??= PartOf(ge);
                if ((string?)sp.Element(P + "bg") != null) e.Target.Background = true;
            }
            var media = cb.Element(P + "tgtEl")?.Element(P + "sndTgt"); _ = media;
        }
        if (r is SetBehavior { DurMs: 0 } sb) sb.DurMs = 1;
        return r;
    }
    string? _part;
    /// <summary>Élément d'un graphique (fond « back », série « s0 », catégorie « c1 », point « s0c1 ») ou nœud d'un diagramme (son identifiant), F-020.</summary>
    static string? PartOf(XElement ge)
    {
        if (ge.Element(A + "dgm") is { } d) return (string?)d.Attribute("bldStep") == "bg" ? null : (string?)d.Attribute("id");
        if (ge.Element(A + "chart") is not { } c) return null; long s = (long?)c.Attribute("seriesIdx") ?? -1, k = (long?)c.Attribute("categoryIdx") ?? -1;
        return (string?)c.Attribute("bldStep") switch { "gridLegend" => "back", "series" => $"s{s}", "category" => $"c{k}", "ptInSeries" or "ptInCategory" => $"s{s}c{k}", _ => null };
    }
    /// <summary>« 0,0; 0.25,0.07; … ; 1,1 » → points (temps, progression) en 100 000es ; forme non lisible → null, signalée.</summary>
    List<long[]>? ReadTimeFilter(string? f)
    {
        if (string.IsNullOrWhiteSpace(f)) return null;
        var o = new List<long[]>();
        foreach (var pt in f.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var c = pt.Split(',', StringSplitOptions.TrimEntries);
            if (c.Length != 2 || !double.TryParse(c[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var t) || !double.TryParse(c[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var v))
            { _s.Diag("warning", "time-filter", $"Courbe de temps illisible « {f} »", null, null); return null; }
            o.Add(new[] { (long)Math.Round(t * 100000), (long)Math.Round(v * 100000) });
        }
        return o.Count < 2 ? null : o;
    }
    static long[]? Pt(XElement? e) => e == null ? null : new[] { (long?)e.Attribute("x") ?? 100000, (long?)e.Attribute("y") ?? 100000 };
    /// <summary>« par » : hsl (h en 60 000es de degré, s et l en 1 000es de %) ou rgb (r, g, b en 1 000es de %).</summary>
    static long[]? ColorBy(XElement? by)
    {
        if (by?.Element(P + "hsl") is { } h) return new[] { (long?)h.Attribute("h") ?? 0, (long?)h.Attribute("s") ?? 0, (long?)h.Attribute("l") ?? 0 };
        if (by?.Element(P + "rgb") is { } g) return new[] { (long?)g.Attribute("r") ?? 0, (long?)g.Attribute("g") ?? 0, (long?)g.Attribute("b") ?? 0 };
        return null;
    }
    PropertyBehavior ReadAnim(XElement b)
    {
        var pb = new PropertyBehavior { CalcMode = (string?)b.Attribute("calcmode") ?? "lin", ValueType = (string?)b.Attribute("valueType") ?? "num" };
        foreach (var tav in b.Element(P + "tavLst")?.Elements(P + "tav") ?? Enumerable.Empty<XElement>())
        {
            var val = tav.Element(P + "val");
            var v = (val?.Element(P + "clrVal") is { } cv ? _s.ColorOf(cv) : null) ?? (string?)val?.Element(P + "fltVal")?.Attribute("val") ?? (string?)val?.Element(P + "strVal")?.Attribute("val") ?? (string?)val?.Element(P + "intVal")?.Attribute("val") ?? "0";
            var tm = (string?)tav.Attribute("tm"); var fm = (string?)tav.Attribute("fmla");
            pb.Keys.Add(new AnimKey { T = tm == null ? (pb.Keys.Count == 0 ? 0 : 100000) : long.Parse(tm, CultureInfo.InvariantCulture), V = v, Fmla = string.IsNullOrEmpty(fm) ? null : fm });
        }
        if (pb.Keys.Count == 0)
        {
            var by = (string?)b.Attribute("by"); var from = (string?)b.Attribute("from"); var to = (string?)b.Attribute("to");
            // sans images clés : de (ou la valeur courante) vers « to », ou décalage « by »
            var at = b.Element(P + "cBhvr")?.Element(P + "attrNameLst")?.Element(P + "attrName")?.Value.Trim() ?? "";
            if (at.Length > 0)
            {
                var cur = at.StartsWith("ppt_", StringComparison.Ordinal) ? "#" + at : at == "style.fontSize" ? "1" : "0"; var start = string.IsNullOrEmpty(from) ? cur : from;
                pb.Keys.Add(new AnimKey { T = 0, V = start }); pb.Keys.Add(new AnimKey { T = 100000, V = !string.IsNullOrEmpty(to) ? to : !string.IsNullOrEmpty(by) ? $"({start})+({by})" : start });
            }
        }
        return pb;
    }
}

/// <summary>Chemin de p:animMotion : coordonnées en fractions de diapositive → 100 000es.</summary>
public static class MotionPath
{
    public static List<PathCommand> Parse(string path)
    {
        var tok = path.Split(new[] { ' ', ',' }, StringSplitOptions.RemoveEmptyEntries); var o = new List<PathCommand>();
        int i = 0; char cmd = 'M'; double cx = 0, cy = 0, sx = 0, sy = 0;
        double N() => double.Parse(tok[i++], CultureInfo.InvariantCulture);
        long K(double v) => (long)Math.Round(v * 100000);
        while (i < tok.Length)
        {
            if (tok[i].Length == 1 && char.IsLetter(tok[i][0])) cmd = tok[i++][0];
            bool rel = char.IsLower(cmd); char C = char.ToUpperInvariant(cmd);
            if (C == 'E') break;
            if (C == 'Z') { o.Add(new PathCommand('Z')); cx = sx; cy = sy; continue; }
            if (C is 'M' or 'L') { double x = N(), y = N(); if (rel) { x += cx; y += cy; } o.Add(new PathCommand(C, K(x), K(y))); cx = x; cy = y; if (C == 'M') { sx = x; sy = y; } continue; }
            if (C == 'C') { var v = new double[6]; for (int j = 0; j < 6; j++) v[j] = N() + (rel ? (j % 2 == 0 ? cx : cy) : 0); o.Add(new PathCommand('C', v.Select(K).ToArray())); cx = v[4]; cy = v[5]; continue; }
            i++;
        }
        return o;
    }
}

internal static class TransitionReader
{
    public static Transition? Read(SlideReader s, XElement sld, string key, string part, string? inheritedFrom = null)
    {
        var tr = sld.Element(P + "transition");
        var ac = sld.Elements(Mc + "AlternateContent").FirstOrDefault(x => x.Descendants(P + "transition").Any());
        if (ac != null) tr = s.ChooseAlternate(ac)?.Element(P + "transition") ?? tr;
        if (tr == null) return null;
        var t = new Transition { InheritedFrom = inheritedFrom };
        var spd = (string?)tr.Attribute("spd") ?? "fast";
        var dur = (string?)tr.Attribute(P14 + "dur");
        t.DurMs = dur != null ? long.Parse(dur, CultureInfo.InvariantCulture) : spd switch { "slow" => 1000, "med" => 750, _ => 500 };
        t.Advance = new Advance { OnClick = (string?)tr.Attribute("advClick") is not ("0" or "false"), AfterMs = (long?)tr.Attribute("advTm") };
        var kindEl = tr.Elements().FirstOrDefault(x => x.Name.LocalName is not ("sndAc" or "extLst"));
        if (kindEl == null) { t.Kind = "cut"; t.DurMs = 0; }
        else
        {
            t.Kind = kindEl.Name.LocalName == "prstTrans" ? "prstTrans:" + ((string?)kindEl.Attribute("prst") ?? "") : kindEl.Name.LocalName;
            foreach (var a in kindEl.Attributes()) if (!a.IsNamespaceDeclaration && a.Name.LocalName != "prst") t.Options[a.Name.LocalName] = JsonValue.Create(a.Value);
            t.Source = new TransitionSource { Element = $"{(kindEl.Name.Namespace == P ? "p" : kindEl.Name.Namespace == P14 ? "p14" : kindEl.Name.Namespace == P15 ? "p15" : kindEl.Name.LocalName == "morph" ? "p159" : "?")}:{kindEl.Name.LocalName}" };
            if (kindEl.Name.LocalName == "cut" && t.DurMs > 0 && dur == null) t.DurMs = 0;
        }
        var snd = tr.Element(P + "sndAc");
        if (snd?.Element(P + "stSnd") is { } st) t.Sound = new TransitionSound { LoopUntilNext = (string?)st.Attribute("loop") is "1" or "true", Media = s.SoundOf(st.Element(P + "snd"), part) };
        if (snd?.Element(P + "endSnd") != null) t.Sound = new TransitionSound { StopPrevious = true };
        _ = key;
        return t;
    }
}
