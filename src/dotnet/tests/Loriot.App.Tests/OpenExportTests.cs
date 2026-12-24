// Export vers le format ouvert de contenus interactifs (F-213).
using System.IO.Compression;
using System.Text.Json.Nodes;
using Loriot.App.Core;
using Xunit;

namespace Loriot.App.Tests;

public class OpenExportTests
{
    private static string Fixtures() { var d = new DirectoryInfo(AppContext.BaseDirectory); while (d != null && !Directory.Exists(Path.Combine(d.FullName, "web", "fixtures", "quiz"))) d = d.Parent; return Path.Combine(d!.FullName, "web", "fixtures", "quiz"); }
    private static (OpenExportReport R, JsonObject Meta, JsonObject Content, List<string> Files) Run(string id, bool older = false)
    {
        var dir = Fixtures(); var f = (JsonObject)JsonNode.Parse(File.ReadAllText(Path.Combine(dir, "contents", id + ".json")))!; var keep = Environment.GetEnvironmentVariable("OMEGIA_H5P"); var path = Path.Combine(keep ?? Path.GetTempPath(), id.Split('.')[0] + (keep == null ? Guid.NewGuid().ToString("N") : "") + ".h5p");
        var r = new OpenExport(dir, (string?)f["lang"] ?? "fr", older).Write(f, path); if (r.Done == 0) { Assert.False(File.Exists(path)); return (r, new(), new(), new()); }
        using var z = ZipFile.OpenRead(path); JsonObject J(string n) { using var s = new StreamReader(z.GetEntry(n)!.Open()); return (JsonObject)JsonNode.Parse(s.ReadToEnd())!; }
        var o = (r, J("h5p.json"), J("content/content.json"), z.Entries.Select(e => e.FullName).ToList()); z.Dispose(); if (keep == null) File.Delete(path); return o;
    }
    private static JsonObject P(JsonObject c, int i) => (JsonObject)c["questions"]![i]!["params"]!;

    [Fact]
    public void F213_quiz_questions_reponses_et_retours()
    {
        var (r, meta, c, _) = Run("tous.quiz"); Assert.Equal("H5P.QuestionSet", (string?)meta["mainLibrary"]); Assert.Contains(meta["preloadedDependencies"]!.AsArray(), d => (string?)d!["machineName"] == "H5P.MultiChoice" && (int?)d["minorVersion"] == 16);
        var one = P(c, 0); Assert.Equal("<p>Quel produit utiliser en premier <strong>recours</strong> ?</p>", (string?)one["question"]); Assert.Equal("single", (string?)one["behaviour"]!["type"]); Assert.True((bool?)one["answers"]![0]!["correct"]); Assert.Equal("Exact.", (string?)one["overallFeedback"]![1]!["feedback"]); Assert.True((bool?)one["behaviour"]!["enableRetry"]);
        Assert.Equal("false", (string?)P(c, 1)["correct"]); Assert.Equal("multi", (string?)P(c, 2)["behaviour"]!["type"]); Assert.Equal("<p>*solution hydro-alcoolique/SHA*</p>", (string?)P(c, 3)["questions"]![0]);
        Assert.Equal("1. *Verser*\n2. *Frotter*\n3. *Sécher*", (string?)P(c, 4)["textField"]); Assert.Equal("*Coude*", (string?)P(c, 5)["distractors"]); Assert.Contains("*sèches/seches*", (string?)P(c, 6)["questions"]![0]);
        Assert.Contains(r.Left, x => x.Reason.Contains("intervalle")); Assert.Contains(r.Left, x => x.Reason.Contains("image")); Assert.Equal(r.Done, c["questions"]!.AsArray().Count); Assert.Equal(80, (int?)c["passPercentage"]);
    }
    [Fact]
    public void F213_medias_et_version_precedente() { var (_, meta, c, files) = Run("media.quiz", true); Assert.Contains("content/audios/audio-1.mp3", files); Assert.Contains("content/videos/video-2.mp4", files); Assert.StartsWith("H5P.Audio", (string?)P(c, 0)["media"]!["type"]!["library"]); Assert.Contains(meta["preloadedDependencies"]!.AsArray(), d => (string?)d!["machineName"] == "H5P.QuestionSet" && (int?)d["minorVersion"] == 20); }
    [Fact]
    public void F213_activites() { Assert.Equal(5, Run("act-accordion.activity").Content["panels"]!.AsArray().Count); var k = Run("act-cards.activity"); Assert.Equal("images/image-1.png", (string?)k.Content["dialogs"]![2]!["image"]!["path"]); Assert.True((int?)k.Content["dialogs"]![2]!["image"]!["width"] > 0); Assert.Contains("Journal : *Papier*", (string?)Run("act-sorting.activity").Content["textField"]); }
    [Fact]
    public void F213_sans_equivalent_rien_n_est_ecrit() { Assert.Single(Run("act-simulation.activity").R.Left); Assert.Equal(0, Run("temps.quiz").R.Done - 1); }
}
