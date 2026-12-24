using System.IO.Compression;
using System.Text;
using System.Text.Json.Nodes;
using Xunit;

namespace Loriot.App.Tests;

public sealed class SharingTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "partage-" + Guid.NewGuid().ToString("N")); public SharingTests() => Directory.CreateDirectory(_dir); public void Dispose() => Directory.Delete(_dir, true);
    [Fact]
    public void F152_executable_lanceur_intact_puis_module_relisible()
    {
        var m = Path.Combine(_dir, "m"); Directory.CreateDirectory(Path.Combine(m, "data")); File.WriteAllText(Path.Combine(m, "index.html"), "<p>été</p>"); File.WriteAllBytes(Path.Combine(m, "data", "a.bin"), Enumerable.Range(0, 300_000).Select(i => (byte)(i * 31)).ToArray()); var l = Path.Combine(_dir, "l.exe"); File.WriteAllBytes(l, new byte[] { 77, 90, 1, 2, 3 });
        var exe = Path.Combine(_dir, "x.exe"); ExePackage.Build(l, m, exe); var b = File.ReadAllBytes(exe); Assert.Equal(new byte[] { 77, 90, 1, 2, 3 }, b[..5]); Assert.Equal("OMEGIA01", Encoding.ASCII.GetString(b[^8..])); var len = (int)BitConverter.ToInt64(b, b.Length - 16); Assert.Equal(b.Length - 5 - 16, len);
        using var z = new ZipArchive(new MemoryStream(b, 5, len)); Assert.Equal(new[] { "data/a.bin", "index.html" }, z.Entries.Select(e => e.FullName)); using var s = z.GetEntry("data/a.bin")!.Open(); var o = new MemoryStream(); s.CopyTo(o); Assert.Equal(File.ReadAllBytes(Path.Combine(m, "data", "a.bin")), o.ToArray()); Assert.False(File.Exists(exe + ".tmp"));
    }
    [Fact]
    public void F214_remarques_fusion_doublons_autre_cours_diapositive_supprimee()
    {
        string F(string by, string course, params string[] r) => new JsonObject { ["format"] = "omegia.comments", ["course"] = course, ["by"] = by, ["list"] = new JsonArray(r.Select((x, i) => (JsonNode)new JsonObject { ["id"] = by + i, ["slide"] = x, ["text"] = "Remarque " + x, ["at"] = "2026-12-24T10:00:0" + i }).ToArray()) }.ToJsonString();
        var s = new Remarks(_dir); Assert.Equal(3, s.Import(F("Alix", "p", "s2", "s9", "s1"), "p")); Assert.Equal(0, s.Import(F("Alix", "p", "s2", "s9", "s1"), "p")); Assert.Equal(1, s.Import(F("Zoé", "p", "s1"), "p")); Assert.Equal(-2, s.Import(F("Zoé", "autre", "s1"), "p")); Assert.Equal(-1, s.Import("{}", "p")); Assert.Equal(-1, s.Import("[1", "p"));
        s.Done("Alix0", true); s.Delete("Zoé0"); var v = new Remarks(_dir).View(new[] { "s1", "s2" }).Select(x => ((int)x!["now"]!, (bool)x["done"]!)); Assert.Equal(new[] { (1, false), (2, true), (0, false) }, v);
    }
    [Fact]
    public void F175_dossiers_lus_sur_place_sources_gardees()
    {
        var a = Path.Combine(_dir, "photos", "été"); Directory.CreateDirectory(a); foreach (var n in new[] { "lac.jpg", "note.txt", "cri.mp3" }) File.WriteAllText(Path.Combine(a, n), "x"); var root = Path.Combine(_dir, "r"); Directory.CreateDirectory(root); var i = new ResourceIndex(root); i.Add(Path.Combine(_dir, "photos")); i.Add(Path.Combine(_dir, "photos")); i.Add(Path.Combine(_dir, "absent")); i.Scan(default);
        Assert.Equal(new[] { "audio", "image" }, i.All.Select(e => e.Kind).Order()); var lac = i.All.Single(e => e.Name == "lac"); i.Credit(lac.Id, " Photo de famille "); var j = new ResourceIndex(root); j.Scan(default); Assert.Equal("Photo de famille", j.CreditOf(j.Find(lac.Id)!)); Assert.Equal(2, j.Folders.Count); j.Remove(j.Folders[0]); j.Scan(default); Assert.Empty(j.All); Assert.True(File.Exists(Path.Combine(a, "lac.jpg")));
    }
}
