using System.Text.Json.Nodes;
using Loriot.App;
using Loriot.HostBridge;
using Loriot.Project;
using Loriot.Publish.Module;
using Loriot.Publish.Scorm;
using Xunit;
using static Loriot.Ooxml.Tests.PptxBuilder;

namespace Loriot.App.Tests;

/// <summary>
/// Squelette traversant (AB0) côté Dev B : présentation (OOXML) + lecture OM simulée → modèle interne de Dev A
/// → réglages du projet → module SCORM publié et validé.
/// </summary>
public class TraversalTests
{
    private static string Src()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (d != null && !File.Exists(Path.Combine(d.FullName, "global.json"))) d = d.Parent;
        return d!.FullName;
    }

    private static byte[] Pptx() => new Loriot.Ooxml.Tests.PptxBuilder()
        .Slide(Rect(2, "Titre", 914400, 914400, 4572000, 1371600, text: "<a:p><a:r><a:rPr lang=\"fr-FR\"/><a:t>Bonjour</a:t></a:r></a:p>") + Rect(3, "Carré", 6096000, 914400, 1828800, 1371600),
               Timing(ClickPar(10, Group(11, 0, EffectPar(12, "entr", 10, 0, "clickEffect", 0, SetVisible(13, 3) + Fade(14, 3, 500))))),
               "<p:transition spd=\"fast\"><p:fade/></p:transition>")
        .Slide(Rect(2, "Fin", 914400, 914400, 4572000, 1371600))
        .Build();

    [Fact]
    public void AB0_presentation_convertie_publiee_en_SCORM_2004_et_validee()
    {
        var root = Path.Combine(Path.GetTempPath(), "eaps-ab0-" + Guid.NewGuid().ToString("N")[..6]);
        Directory.CreateDirectory(root);
        var pptx = Path.Combine(root, "Cours.pptx");
        File.WriteAllBytes(pptx, Pptx());
        var copy = Path.Combine(root, "cache", "copie.pptx");
        Assert.True(ConversionPipeline.TryCopyFromDisk(pptx, copy, savedInHost: true, new SystemAttributesProbe()));

        var presets = Path.Combine(Src(), "tables", "provisional", "presets.csv");
        var pipe = new ConversionPipeline(presets, Path.Combine(root, "cache"));
        var model0 = Loriot.Ooxml.OoxmlReader.Read(copy).Model;
        var ids = model0.Slides.Select(s => long.Parse(s.Key[1..])).ToList();
        // Lecture OM simulée (ce que HostGatewayCore renvoie sur le poste) : ordre effectif + nom affiché.
        var om = new Loriot.HostBridge.OmSnapshot("17925", pptx, 960, 540, new[]
        {
            new Loriot.HostBridge.OmSlide(ids[0], 1, false, "Bonjour", new[] { new OmShape(3, "Carré", 2, new OmBox(480, 72, 144, 108), 0, true, "", null, false, Array.Empty<OmTextLine>(), null) },
                new[] { new Loriot.HostBridge.OmEffect(0, 3, 10, "Fondu", 1, 0, 0.5, 1, false, null, null) }, Array.Empty<IReadOnlyList<Loriot.HostBridge.OmEffect>>(), new OmTransition(1793, 0.5, true, false, 0)),
        });
        var conv = pipe.Run(copy, "proj-ab0", om);
        Assert.Equal(2, ((JsonArray)conv.Model["slides"]!).Count);
        Assert.True(File.Exists(Path.Combine(pipe.CacheDir("proj-ab0"), "model.json")));
        var (exact, approx, fallback, unsupported) = ConversionPipeline.Counts(conv.Report);
        Assert.True(exact + approx + fallback + unsupported > 0);

        var store = new ProjectStore(Path.Combine(root, "local"));
        using var session = store.Create(pptx, "Cours");
        session.Document.SyncSlideOrder(ids);
        session.Document.Slide("s" + ids[1])["titleOverride"] = "Conclusion";
        session.Save();

        var runtime = Path.Combine(Src(), "web", "dist", "player-runtime");
        Assert.True(File.Exists(Path.Combine(runtime, "runtime-manifest.json")), "construire le runtime");
        var r = new ModulePublisher(ConversionPipeline.Scene(conv)).Publish(conv.Model, session.Document,
            new PublishOptions { OutputDir = Path.Combine(root, "publication", "Cours"), RuntimeDir = runtime, Lms = LmsTarget.Scorm2004Fourth, PresentationDir = root });
        Assert.Empty(ScormValidator.Validate(r.ModuleDir, LmsTarget.Scorm2004Fourth));
        Assert.True(File.Exists(r.ZipPath));
        Assert.Contains("Conclusion", File.ReadAllText(Path.Combine(r.ModuleDir, "data", "course.js")));
        // incrémental : seconde conversion sans OM ⇒ aucune diapositive reconvertie
        var again = pipe.Run(copy, "proj-ab0", null);
        Assert.Empty(again.Reconverted);
        Directory.Delete(root, true);
    }

    [Fact]
    public void Lien_presentation_projet_partie_XML_personnalisee_relue_par_le_magasin()
    {
        var xml = CustomXmlLink.BuildPart("1b2c3d4e-0000-4000-8000-000000000123", "Cours.loriot");
        Assert.Contains("urn:loriot:project:1", xml);
        Assert.Equal(HostGatewayCore.ProjectNamespace, CustomXmlLink.Namespace);
    }
}
