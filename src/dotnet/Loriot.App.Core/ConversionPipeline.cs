using System.Text.Json.Nodes;
using Loriot.Convert;
using Loriot.Model;
using Loriot.Ooxml;
using Loriot.Publish.Module;
using Loriot.Publish.Scene;
using HB = Loriot.HostBridge;

namespace Loriot.App;

/// <summary>Résultat d'une conversion : modèle (IF-1, JSON), actifs, rapport de fidélité, diapositives reconverties.</summary>
public sealed record ConversionOutput(JsonObject Model, PresentationModel Typed, IReadOnlyDictionary<string, AssetBytes> Assets,
    FidelityReport Report, IReadOnlyList<string> Reconverted);

/// <summary>
/// Lecture double vers le modèle interne de Dev A (F-001, §2.2) : copie du fichier (jamais l'original), lecture OOXML
/// (`Loriot.Ooxml`), lecture du modèle objet (HostGateway, IF-3) adaptée au DTO du convertisseur, rapprochement
/// (`Loriot.Convert`), incrémental par empreinte de diapositive (F-140) ; modèle et actifs en cache local (I-49).
/// </summary>
public sealed class ConversionPipeline
{
    private readonly Converter _converter;
    private readonly string _cacheRoot;
    private PresentationModel? _previous;

    public ConversionPipeline(string presetsCsv, string cacheRoot)
    {
        _converter = new Converter(PresetTable.Load(presetsCsv));
        _cacheRoot = cacheRoot;
    }

    public string CacheDir(string projectId) => Path.Combine(_cacheRoot, projectId);

    /// <summary>Adaptation du DTO de HostGateway (Dev B) vers celui du convertisseur (Dev A). Unités : points.</summary>
    public static Loriot.Convert.OmSnapshot MapOm(HB.OmSnapshot om) => new()
    {
        HostBuild = om.HostBuild,
        Slides = om.Slides.Select(s => new Loriot.Convert.OmSlide
        {
            SlideId = s.SlideId,
            MainSequence = s.MainSequence.Select(e => new Loriot.Convert.OmEffect
            {
                ShapeId = e.ShapeId, EffectType = e.EffectType, Exit = e.Exit, DisplayName = e.DisplayName, DelaySec = e.TriggerDelaySec, DurationSec = e.DurationSec,
            }).ToList(),
            TextFrames = s.Shapes.Where(sh => sh.Lines.Count > 0).Select(sh => Frame(sh.Id, null, sh.Box, sh.Rotation, sh.FlipV, sh.Lines)).Concat(s.Shapes.SelectMany(sh => (sh.Parts ?? Array.Empty<HB.OmPart>()).Select(q => Frame(sh.Id, q.Key, q.Box, q.Rotation, q.FlipV, q.Lines)))).ToList(),
            Charts = s.Shapes.Where(sh => sh.Chart != null).Select(sh => new Loriot.Convert.OmChart { ShapeId = sh.Id, Plot = Four(sh.Chart!.Plot)!, Title = Four(sh.Chart.Title), Legend = Four(sh.Chart.Legend), Axes = sh.Chart.Axes.Select(a => new Loriot.Convert.OmChartAxis { Type = a.Type, Group = a.Group, Min = a.Min, Max = a.Max, Major = a.Major, Title = Four(a.Title) }).ToList() }).ToList(),
        }).ToList(),
    };

    static double[]? Four(HB.OmBox? b) => b == null ? null : new[] { b.Left, b.Top, b.Width, b.Height };
    static OmTextFrame Frame(long id, string? key, HB.OmBox b, double rot, bool flipV, IReadOnlyList<HB.OmTextLine> lines) => new()
    {
        ShapeId = id, Key = key, ShapeLeft = b.Left, ShapeTop = b.Top, ShapeWidth = b.Width, ShapeHeight = b.Height, Rotation = rot, FlipV = flipV,
        Lines = lines.Select(l => new OmLine { Paragraph = l.Paragraph, Start = l.Start, Length = l.Length, Left = l.Box.Left, Top = l.Box.Top, Width = l.Box.Width, Height = l.Box.Height }).ToList(),
    };

    /// <summary>Convertit une copie du fichier ; `om` absent ⇒ lecture du fichier seule (éditeur autonome, hôte absent).</summary>
    public ConversionOutput Run(string pptxCopy, string projectId, HB.OmSnapshot? om)
    {
        var file = OoxmlReader.Read(pptxCopy);
        var res = _converter.Convert(file, om == null ? null : MapOm(om), _previous);
        _previous = res.Model;
        var json = JsonNode.Parse(ModelJson.Serialize(res.Model))!.AsObject();
        var dir = CacheDir(projectId);
        Directory.CreateDirectory(dir);
        Loriot.Project.AtomicFile.Write(Path.Combine(dir, "model.json"), Loriot.Project.DeterministicJson.ToBytes(json));
        Loriot.Project.AtomicFile.Write(Path.Combine(dir, "fidelity-report.json"), ModelJson.SerializeUtf8(res.Report));
        return new ConversionOutput(json, res.Model, res.Assets, res.Report, res.ReconvertedSlides);
    }

    /// <summary>Compilateur de scène de Dev A alimenté par les actifs de la conversion.</summary>
    public static ISceneProvider Scene(ConversionOutput c) =>
        new SceneCompiler(id => c.Assets.TryGetValue(id, out var a) ? new SceneAsset(a.Data, a.Ext) : null, f => Fonts.Read(f, false, false), Fonts.Read);
    private static readonly Loriot.Publish.Fonts.InstalledFonts Fonts = Loriot.Publish.Fonts.InstalledFonts.ForWindows();

    /// <summary>Compteurs pour le ruban (image et info-bulle de « Fidélité »).</summary>
    public static (int, int, int, int) Counts(FidelityReport r) => ((int)r.Summary.Exact, (int)r.Summary.Approx, (int)r.Summary.Fallback, (int)r.Summary.Unsupported);

    /// <summary>
    /// Copie de travail (N3, §1.9) : présentation enregistrée et locale ⇒ copie disque en lecture partagée ; sinon
    /// l'appelant demande `SaveCopyAs` à l'hôte (sur action explicite de l'auteur).
    /// </summary>
    public static bool TryCopyFromDisk(string presentation, string target, bool savedInHost, Loriot.Project.IFileAttributesProbe probe)
    {
        if (!savedInHost || !File.Exists(presentation)) return false;
        if (Loriot.Project.SyncAwareness.Classify(probe.Get(presentation)) != Loriot.Project.SyncState.Local) return false;
        Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        using var src = new FileStream(presentation, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        using var dst = File.Create(target);
        src.CopyTo(dst);
        return true;
    }
}
