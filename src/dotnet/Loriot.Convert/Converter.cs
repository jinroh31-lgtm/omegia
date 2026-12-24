// Loriot.Convert — rapprochement de la lecture double (I-01), nommage par la table des préréglages,
// statuts de fidélité (F-032), voie générique (F-014), décisions de repli (F-033), conversion incrémentale.
using System.Globalization;
using System.Text.Json.Nodes;
using Loriot.Model;
using Loriot.Ooxml;

namespace Loriot.Convert;

/// <summary>Table (presetClass, presetId, presetSubtype) → kind interne + options (I-01).</summary>
public sealed class PresetTable
{
    readonly Dictionary<(string, long, long?), (string kind, SortedDictionary<string, string> opts)> _map = new();
    public string Source { get; private set; } = "";
    public bool Provisional { get; private set; }
    public static PresetTable Load(string csvPath)
    {
        var t = new PresetTable { Source = csvPath, Provisional = csvPath.Replace('\\', '/').Contains("/provisional/") };
        foreach (var raw in File.ReadAllLines(csvPath))
        {
            var line = raw.Trim(); if (line.Length == 0 || line.StartsWith('#')) continue;
            var f = line.Split(';'); if (f.Length < 4) continue;
            long? sub = f[2] == "*" ? null : long.Parse(f[2], CultureInfo.InvariantCulture);
            var opts = new SortedDictionary<string, string>(StringComparer.Ordinal);
            if (f.Length > 4) foreach (var kv in f[4].Split(',', StringSplitOptions.RemoveEmptyEntries)) { var p = kv.Split('='); if (p.Length == 2) opts[p[0]] = p[1]; }
            t._map[(f[0], long.Parse(f[1], CultureInfo.InvariantCulture), sub)] = (f[3], opts);
        }
        return t;
    }
    public bool TryGet(string? cls, long? id, long? sub, out string kind, out SortedDictionary<string, string> opts)
    {
        kind = ""; opts = new();
        if (cls == null || id == null) return false;
        if (_map.TryGetValue((cls, id.Value, sub), out var v) || _map.TryGetValue((cls, id.Value, null), out v)) { kind = v.kind; opts = v.opts; return true; }
        return false;
    }
}

/// <summary>Niveaux relevés par le banc : chaque effet joué, comparé image par image au film produit par PowerPoint (tables/mesures.csv).</summary>
public static class Measured
{
    static readonly Lazy<Dictionary<string, string>> Table = new(() =>
    {
        using var r = new StreamReader(typeof(Measured).Assembly.GetManifestResourceStream("mesures.csv")!);
        return r.ReadToEnd().Split('\n').Where(l => l.Length > 0 && l[0] != '#').Select(l => l.Split(';')).ToDictionary(c => $"{c[0]};{c[1]};{c[2]}", c => c[3]);
    });
    public static FidelityStatus? Status(string cls, int id, int subtype, string? transition = null) =>
        Table.Value.TryGetValue(transition != null ? $"transition;{transition};0" : $"{cls};{id};{subtype}", out var n) ? n switch
        {
            "exact" => FidelityStatus.Exact,
            "proche" => FidelityStatus.Of("approx", "Très proche de PowerPoint : écart de quelques pixels sur certaines images"),
            "aleatoire" => FidelityStatus.Of("approx", "Motif aléatoire : même aspect, tirage différent"),
            _ => FidelityStatus.Of("approx", "Écart visible avec PowerPoint sur le cas de référence"),
        } : null;
}

/// <summary>Ce que le moteur web sait jouer (tenir aligné avec engine/src/compile.ts et filters.ts).</summary>
public static class EngineSupport
{
    public static readonly HashSet<string> Attrs = new(StringComparer.Ordinal) { "ppt_x", "ppt_y", "ppt_w", "ppt_h", "style.rotation", "r", "ppt_r", "style.opacity", "style.visibility", "fillcolor", "fill.color", "stroke.color", "ln.color", "style.color", "xshear", "style.fontWeight", "style.fontStyle", "style.fontFamily", "style.fontSize", "style.textDecorationUnderline", "", "fill.on", "stroke.on" };
    public static readonly HashSet<string> Filters = new(StringComparer.Ordinal) { "fade", "image", "pixelate", "wipe", "slide", "barn", "blinds", "box", "checkerboard", "circle", "diamond", "dissolve", "plus", "randombar", "strips", "wedge", "wheel" };
    public static readonly HashSet<string> Transitions = new(StringComparer.Ordinal) { "cut", "fade", "push", "wipe", "split", "reveal", "randomBar", "circle", "diamond", "plus", "zoom", "pull", "cover", "flash", "dissolve", "checker", "blinds", "comb", "wheel", "wedge", "strips", "none" };
    /// <summary>Morphose, transitions en perspective, à matière et de contenu dynamique (F-025, F-027) : reproduites d'après leur description, non encore comparées au film.</summary>
    public static readonly HashSet<string> Space = new(StringComparer.Ordinal) { "morph", "prism", "flip", "gallery", "switch", "doors", "window", "warp", "flythrough", "newsflash", "pan", "conveyor", "ferris", "ripple", "wheelReverse", "honeycomb", "glitter", "shred", "vortex", "random", "prstTrans:fallOver", "prstTrans:drape", "prstTrans:curtains", "prstTrans:wind", "prstTrans:prestige", "prstTrans:fracture", "prstTrans:crush", "prstTrans:peelOff", "prstTrans:pageCurlDouble", "prstTrans:pageCurlSingle", "prstTrans:airplane", "prstTrans:origami" };
    /// <summary>Motif d'impossibilité, ou null si le comportement est jouable.</summary>
    public static string? Unsupported(Behavior b) => b switch
    {
        PropertyBehavior p when !Attrs.Contains(p.Attr) => $"propriété animée « {p.Attr} » non prise en charge",
        SetBehavior { Attr: "fill.type", To: "solid" } => null, // remplissage uni : déjà l'état rendu
        SetBehavior s when !Attrs.Contains(s.Attr) => $"réglage instantané « {s.Attr} » non pris en charge",
        ColorBehavior c when !Attrs.Contains(c.Attr) => $"couleur animée « {c.Attr} » non prise en charge",
        FilterBehavior f when !Filters.Contains(f.Filter.Split('(')[0].Trim().ToLowerInvariant()) => $"filtre de révélation « {f.Filter} » inconnu",
        _ => null,
    };
}

/// <summary>Instantané de la lecture du modèle objet (fourni par HostGateway, IF-3, Dev B). Unités : points (OM).</summary>
public sealed class OmSnapshot
{
    public string? HostBuild { get; set; }
    public List<OmSlide> Slides { get; set; } = new();
}
public sealed class OmSlide
{
    public long SlideId { get; set; }
    /// <summary>Effets de la séquence principale dans l'ordre effectif.</summary>
    public List<OmEffect> MainSequence { get; set; } = new();
    public List<OmTextFrame> TextFrames { get; set; } = new();
    public List<OmChart> Charts { get; set; } = new();
}
public sealed class OmEffect { public long ShapeId { get; set; } public int EffectType { get; set; } public bool Exit { get; set; } public string? DisplayName { get; set; } public double DelaySec { get; set; } public double DurationSec { get; set; } }
/// <summary>Géométrie d'un graphique lue dans l'hôte (points, relative au cadre).</summary>
public sealed class OmChart { public long ShapeId { get; set; } public double[] Plot { get; set; } = new double[4]; public double[]? Title { get; set; } public double[]? Legend { get; set; } public List<OmChartAxis> Axes { get; set; } = new(); }
public sealed class OmChartAxis { public int Type { get; set; } public int Group { get; set; } public double? Min { get; set; } public double? Max { get; set; } public double? Major { get; set; } public double[]? Title { get; set; } }
public sealed class OmTextFrame { public long ShapeId { get; set; } public double ShapeLeft { get; set; } public double ShapeTop { get; set; } public double ShapeWidth { get; set; } public double ShapeHeight { get; set; } /* rotation affichée, en degrés */ public double Rotation { get; set; } public bool FlipV { get; set; } /* forme d'un groupe ou d'un diagramme */ public string? Key { get; set; } public List<OmLine> Lines { get; set; } = new(); }
public sealed class OmLine { public int Paragraph { get; set; } public int Start { get; set; } public int Length { get; set; } public double Left { get; set; } public double Top { get; set; } public double Width { get; set; } public double Height { get; set; } }

public sealed class ConversionResult
{
    public required PresentationModel Model { get; init; }
    public required FidelityReport Report { get; init; }
    public List<string> ReconvertedSlides { get; } = new();
    public SortedDictionary<string, AssetBytes> Assets { get; init; } = new(StringComparer.Ordinal);
}

public sealed class Converter
{
    public const string Version = "0.1.0";
    readonly PresetTable _presets;
    public Converter(PresetTable presets) => _presets = presets;

    /// <param name="fallbackCache">segments de repli déjà produits par l'hôte (clé = identifiant d'effet)</param>
    public ConversionResult Convert(OoxmlResult file, OmSnapshot? om = null, PresentationModel? previous = null, IReadOnlyDictionary<string, FallbackSegmentRef>? fallbackCache = null)
    {
        var m = file.Model; m.ConverterVersion = Version; m.HostBuild = om?.HostBuild;
        var res = new ConversionResult { Model = m, Report = new FidelityReport(), Assets = file.Assets };
        var prevByKey = previous?.Slides.ToDictionary(s => s.Key) ?? new();
        for (int i = 0; i < m.Slides.Count; i++)
        {
            var s = m.Slides[i];
            // incrémental (F-140) : diapositive inchangée ⇒ conversion précédente réutilisée telle quelle
            if (prevByKey.TryGetValue(s.Key, out var ps) && ps.Fingerprint == s.Fingerprint && om == null) { ps.Index = s.Index; m.Slides[i] = ps; continue; }
            res.ReconvertedSlides.Add(s.Key);
            var oms = om?.Slides.FirstOrDefault(x => "s" + x.SlideId.ToString(CultureInfo.InvariantCulture) == s.Key);
            if (oms != null) Reconcile(s, oms, m);
            foreach (var e in AllEffects(s)) Classify(e, m, fallbackCache);
            if (s.Transition != null) ClassifyTransition(s.Transition, fallbackCache, s.Key);
        }
        res.Model.Diagnostics.Sort((a, b) => string.CompareOrdinal((a.Slide ?? "") + a.Code + (a.Object ?? ""), (b.Slide ?? "") + b.Code + (b.Object ?? "")));
        var report = FidelityReport.Build(m);
        return new ConversionResult { Model = m, Report = report, Assets = file.Assets }.With(res.ReconvertedSlides);
    }

    static IEnumerable<Effect> AllEffects(SlideModel s) => s.Timing.Main.SelectMany(x => x.Effects).Concat(s.Timing.Interactive.SelectMany(x => x.Effects));

    void Classify(Effect e, PresentationModel m, IReadOnlyDictionary<string, FallbackSegmentRef>? cache)
    {
        var known = _presets.TryGet(e.Source.PresetClass, e.Source.PresetId, e.Source.PresetSubtype, out var kind, out var opts);
        if (known) { e.Kind = kind; foreach (var kv in opts) e.Options.TryAdd(kv.Key, JsonValue.Create(kv.Value)); }
        var reasons = e.Behaviors.Select(EngineSupport.Unsupported).Where(r => r != null).ToList();
        if (m.Diagnostics.Any(d => d.Code == "unknown-behavior" && d.Object == e.Id)) reasons.Add("comportement inconnu ignoré à la lecture");
        if (reasons.Count > 0 || e.Behaviors.Count == 0 && e.Cls is not ("media" or "verb"))
        {
            var motif = reasons.Count > 0 ? string.Join(" ; ", reasons!) : "effet sans comportement lisible";
            if (cache != null && cache.TryGetValue(e.Id, out var seg)) { e.Fallback = seg; e.Fidelity = FidelityStatus.Of("fallback", $"Remplacé par un rendu de l'hôte ({motif}) : accessibilité réduite, interactivité figée pendant le segment"); }
            else e.Fidelity = FidelityStatus.Of("unsupported", $"{motif} : rendu de repli à produire par l'hôte (F-033)");
            return;
        }
        e.Fidelity = Measured.Status(e.Source.PresetClass ?? "", (int)(e.Source.PresetId ?? 0), (int)(e.Source.PresetSubtype ?? 0))
            ?? FidelityStatus.Of("approx", known ? "Variante non comparée au film de PowerPoint" : "Préréglage non répertorié : joué par la voie générique à partir de ses comportements (F-014)");
    }

    static void ClassifyTransition(Transition t, IReadOnlyDictionary<string, FallbackSegmentRef>? cache, string slideKey)
    {
        if (EngineSupport.Transitions.Contains(t.Kind)) { t.Fidelity = t.Kind is "cut" or "none" ? FidelityStatus.Exact : Measured.Status("transition", 0, 0, t.Kind) ?? FidelityStatus.Of("approx", "Transition non comparée au film de PowerPoint"); return; }
        if (EngineSupport.Space.Contains(t.Kind)) { t.Fidelity = Measured.Status("transition", 0, 0, t.Kind) ?? FidelityStatus.Of("approx", t.Kind == "morph" ? "Morphose reproduite, non comparée au film de PowerPoint" : "Transition reproduite de façon approchée, non comparée au film de PowerPoint"); return; }
        if (cache != null && cache.TryGetValue($"{slideKey}/transition", out var seg)) { t.Fallback = seg; t.Fidelity = FidelityStatus.Of("fallback", $"Transition « {t.Kind} » remplacée par un rendu de l'hôte"); return; }
        t.Fidelity = FidelityStatus.Of("unsupported", $"Transition « {t.Kind} » (3D, particules ou contenu dynamique, lot L5) : rendu de repli à produire par l'hôte");
    }

    /// <summary>Règle I-01 : le fichier fait foi pour la structure de minutage, le modèle objet pour l'ordre effectif et la mise en page du texte.</summary>
    static void Reconcile(SlideModel s, OmSlide om, PresentationModel m)
    {
        var file = s.Timing.Main.SelectMany(x => x.Effects).ToList();
        if (om.MainSequence.Count == file.Count)
        {
            var omShapes = om.MainSequence.Select(x => $"{s.Key}/o{x.ShapeId}").ToList();
            var fileShapes = file.Select(x => HostLines.Frame(x.Target.Node)).ToList();
            if (!omShapes.SequenceEqual(fileShapes))
            {
                m.Diagnostics.Add(new Diagnostic { Level = "warning", Code = "divergence-order", Slide = s.Key, Message = "Ordre des effets différent entre le fichier et PowerPoint : l'ordre de PowerPoint est retenu (I-01)" });
                // réordonnancement stable par cible, dans l'ordre du modèle objet
                var pool = file.ToList(); var ordered = new List<Effect>();
                foreach (var sh in omShapes) { var k = pool.FindIndex(e => HostLines.Frame(e.Target.Node) == sh); if (k >= 0) { ordered.Add(pool[k]); pool.RemoveAt(k); } }
                ordered.AddRange(pool);
                int idx = 0; foreach (var st in s.Timing.Main) for (int j = 0; j < st.Effects.Count; j++) st.Effects[j] = ordered[idx++];
            }
            for (int i = 0; i < file.Count; i++)
            {
                var e = s.Timing.Main.SelectMany(x => x.Effects).ElementAt(i); var o = om.MainSequence[i];
                e.Source.OmEffectType = o.EffectType; e.Source.OmDisplayName = o.DisplayName;
                if (Math.Abs(o.DurationSec * 1000 - e.DurMs) > 1 || Math.Abs(o.DelaySec * 1000 - e.DelayMs) > 1)
                    m.Diagnostics.Add(new Diagnostic { Level = "info", Code = "divergence-timing", Slide = s.Key, Object = e.Id, Message = $"Minutage lu dans PowerPoint ({o.DelaySec:0.###} s / {o.DurationSec:0.###} s) différent du fichier : le fichier fait foi" });
            }
        }
        else m.Diagnostics.Add(new Diagnostic { Level = "warning", Code = "divergence-count", Slide = s.Key, Message = $"{file.Count} effets dans le fichier, {om.MainSequence.Count} dans PowerPoint" });
        foreach (var c in om.Charts) if (HostLines.Find(s.Layers, $"{s.Key}/o{c.ShapeId}") is ChartNode cn) HostCharts.Apply(cn, c);
        // lignes de texte mises en page par l'hôte (I-10)
        foreach (var tf in om.TextFrames)
        {
            if (HostLines.Find(s.Layers, $"{s.Key}/o{tf.Key ?? tf.ShapeId.ToString(System.Globalization.CultureInfo.InvariantCulture)}") is not ShapeNode sn || !HostLines.Apply(sn, tf)) continue;
            if (sn.Fidelity.Status == "approx" && sn.Fidelity.Reason?.StartsWith("Coupures") == true) sn.Fidelity = FidelityStatus.Exact;
        }
    }
}

internal static class ConversionResultExt
{
    public static ConversionResult With(this ConversionResult r, List<string> reconverted) { r.ReconvertedSlides.AddRange(reconverted); return r; }
}
