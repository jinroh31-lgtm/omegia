using System.Text.Json.Nodes;
using Loriot.Project;
using Loriot.Publish.Module;
using Xunit;

namespace Loriot.App.Tests;

public sealed class LanguageVersionsTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "langues-" + Guid.NewGuid().ToString("N"));
    public LanguageVersionsTests() => Directory.CreateDirectory(_dir);
    public void Dispose() => Directory.Delete(_dir, true);

    private (string File, ProjectDocument Doc) Course(string name, string lang, string? from = null, bool project = true)
    {
        var f = Path.Combine(_dir, name + ".pptx"); Directory.CreateDirectory(Path.GetDirectoryName(f)!); File.WriteAllText(f, ""); var d = ProjectDocument.New(Guid.NewGuid().ToString("D"), name + ".pptx", "Titre " + lang, lang); if (from != null) d.Course["translatedFrom"] = from;
        if (project) { var data = ProjectStore.DataDirFor(f); Directory.CreateDirectory(data); File.WriteAllBytes(Path.Combine(data, ProjectStore.ProjectFileName), d.ToBytes()); } return (f, d);
    }

    [Fact]
    public void F156_traductions_du_dossier_proposees_et_choix_garde()
    {
        var (file, doc) = Course("Cours", "fr"); Course("Cours - en", "en", doc.ProjectId); Course("Autre sujet", "es"); Course("sous-dossier/Kurs", "de");
        var l = LanguageVersions.List(file, doc); var en = Assert.Single(l); Assert.Equal(("English", false, null), (en.Name, en.On, en.Problem));   // proposée, jamais cochée d'office
        LanguageVersions.Set(file, doc, en.File, true); LanguageVersions.Set(file, doc, en.File, true); Assert.Equal("Cours - en.pptx", (string?)Assert.Single((JsonArray)doc.Course["versions"]!));
        var de = Path.Combine(_dir, "sous-dossier", "Kurs.pptx"); LanguageVersions.Set(file, doc, de, true); l = LanguageVersions.List(file, doc); Assert.Equal(new[] { "en", "de" }, l.Select(v => v.Lang)); Assert.All(l, v => Assert.True(v.On));
        LanguageVersions.Set(file, doc, en.File, false); LanguageVersions.Set(file, doc, de, false); Assert.Null(doc.Course["versions"]);
    }

    [Fact]
    public void F156_versions_inutilisables_expliquees()
    {
        var (file, doc) = Course("Cours", "fr"); var (sans, _) = Course("Sans projet", "it", null, false); var (deux, _) = Course("Cours bis", "fr"); foreach (var f in new[] { sans, deux, Path.Combine(_dir, "partie.pptx") }) LanguageVersions.Set(file, doc, f, true);
        Assert.Equal(new[] { "noProject", "sameLang", "missing" }, LanguageVersions.List(file, doc).Select(v => v.Problem));
    }

    [Fact]
    public void F156_depuis_la_traduction_l_original_est_propose()
    {
        var (_, doc) = Course("Cours", "fr"); var (en, d) = Course("Cours - en", "en", doc.ProjectId); Assert.Equal("Français", Assert.Single(LanguageVersions.List(en, d)).Name);
    }

    [Fact]
    public void F144_reglages_de_protection_gardes_sans_jamais_sortir_la_cle()
    {
        var (file, doc) = Course("Cours", "fr"); var data = ProjectStore.DataDirFor(file); var img = Path.Combine(_dir, "logo.PNG"); File.WriteAllBytes(img, new byte[] { 1, 2, 3 }); ProtectionSettings.SetMark(doc, data, img); Protection.SetPassword(doc, "assez long");
        ProtectionSettings.Set(doc, new JsonObject { ["from"] = "2027-01-04T08:30", ["until"] = "2027-01-03T08:30", ["domains"] = "https://Exemple.fr/x, a_b, exemple.fr", ["pos"] = "tl", ["opacity"] = 500, ["link"] = "exemple.fr" });
        var s = ProtectionSettings.State(doc); Assert.True((bool)s["password"]!); Assert.True((bool)s["order"]!); Assert.Equal("[\"exemple.fr\"]", s["domains"]!.ToJsonString()); Assert.Equal("[\"a_b\"]", s["bad"]!.ToJsonString()); Assert.Equal(("logo.PNG", "tl", 100, "https://exemple.fr"), ((string)s["mark"]!["name"]!, (string)s["mark"]!["pos"]!, (int)s["mark"]!["opacity"]!, (string)s["mark"]!["link"]!));
        Assert.DoesNotContain((string)doc.Course["protect"]!["password"]!["key"]!, s.ToJsonString()); Assert.True(File.Exists(Path.Combine(data, ((string)doc.Course["protect"]!["mark"]!["ref"]!).Replace('/', Path.DirectorySeparatorChar)))); Assert.Empty((JsonArray)ProtectionSettings.State(doc)["bad"]!);
        Protection.SetPassword(doc, ""); ProtectionSettings.Set(doc, new JsonObject { ["removeMark"] = true }); Assert.Null(doc.Course["protect"]);
    }
}
