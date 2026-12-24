using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Loriot.App;
using Loriot.Project;
using Loriot.Publish.Module;
using Xunit;

namespace Loriot.App.Tests;

public class AttachTests : IDisposable
{
    private readonly string _d = Directory.CreateTempSubdirectory("joints").FullName;
    public void Dispose() => Directory.Delete(_d, true);
    private string Put(string p, string t = "x") { var f = Path.Combine(_d, p); Directory.CreateDirectory(Path.GetDirectoryName(f)!); File.WriteAllText(f, t); return f; }

    [Fact]
    public void F060_fichier_copie_et_programme_refuse()
    {
        var data = Path.Combine(_d, "projet"); var o = Attachments.AddFile(data, Put("Mes docs/Plan_été (2).pdf", "abc"))!; Assert.Equal(("Plan_été (2).pdf", "Plan été (2)", 3L), ((string)o["name"]!, (string)o["title"]!, (long)o["size"]!)); Assert.Equal("abc", File.ReadAllText(Path.Combine(data, (string)o["ref"]!)));
        Assert.Null(Attachments.AddFile(data, Put("outil.EXE"))); Assert.Null(Attachments.AddFile(data, Path.Combine(_d, "absent.pdf")));
    }
    [Fact]
    public void F062_dossier_copie_sans_fichiers_caches_et_limites()
    {
        var h = Put("site/index.html"); Put("site/img/été 1.svg"); Put("site/desktop.ini"); Put("site/.git/config"); Directory.CreateSymbolicLink(Path.Combine(_d, "site", "boucle"), Path.Combine(_d, "site")); var data = Path.Combine(_d, "projet");
        var o = Attachments.AddWeb(data, h, true); Assert.Equal(2, (int)o["count"]!); Assert.True(File.Exists(Path.Combine(data, "web", (string)o["dir"]!, "img", "été 1.svg"))); Assert.Equal(1, (int)Attachments.AddWeb(data, h, false)["count"]!); Assert.True(Attachments.Scan(Path.Combine(_d, "site"), maxFiles: 1).TooBig); Assert.True(Attachments.Scan(Path.Combine(_d, "site"), max: 1).TooBig);
    }
    [Fact]
    public void F060_F062_donnees_nettoyees()
    {
        var d = DocsContent.Clean((JsonArray)JsonNode.Parse("""[{"id":"a","title":" T ","ref":"media/x.pdf","name":"x.pdf","size":4,"missing":true},{"id":"b","ref":"../secret"},{"id":"c d"},{"id":"e","url":" https://a.fr ","check":"faux"}]""")!); Assert.Equal("""[{"id":"a","title":"T","ref":"media/x.pdf","name":"x.pdf","size":4},{"id":"e","title":"","url":"https://a.fr"}]""", d.ToJsonString());
        var w = WebContent.Clean((JsonArray)JsonNode.Parse("""[{"id":"a","mode":"file","dir":"../x","entry":"a.html","x":95,"y":-4,"w":50,"h":900,"delay":-2},{"id":"b","mode":"file","dir":"w1","entry":"../a.html"},{"id":"c","url":"https://a.fr","win":"full","show":"window"}]""")!); Assert.False(((JsonObject)w[0]!).ContainsKey("dir")); Assert.False(((JsonObject)w[1]!).ContainsKey("dir")); Assert.Equal((50.0, 0.0, 100.0), ((double)w[0]!["x"]!, (double)w[0]!["y"]!, (double)w[0]!["h"]!)); Assert.Equal("full", (string?)w[2]!["win"]);
    }

    private sealed class Fake(Func<HttpRequestMessage, HttpResponseMessage> f) : HttpMessageHandler { protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage q, CancellationToken c) => Task.FromResult(f(q)); }
    [Theory]
    [InlineData(200, null, null, "ok")]
    [InlineData(200, "SAMEORIGIN", null, "refused")]
    [InlineData(200, null, "default-src 'self'; frame-ancestors 'none'", "refused")]
    [InlineData(200, "DENY", "frame-ancestors *", "ok")]
    [InlineData(200, null, "frame-ancestors https://ailleurs.fr", "refused")]
    [InlineData(200, null, "default-src 'self'", "ok")]
    [InlineData(404, null, null, "gone")]
    [InlineData(403, null, null, "unreachable")]
    public async Task F060_F062_verification_d_une_adresse(int status, string? xfo, string? csp, string expected)
    {
        using var p = new LinkProbe(new Fake(_ => { var r = new HttpResponseMessage((HttpStatusCode)status); if (xfo != null) r.Headers.TryAddWithoutValidation("X-Frame-Options", xfo); if (csp != null) r.Headers.TryAddWithoutValidation("Content-Security-Policy", csp); return r; })); Assert.Equal(expected, await p.Check("https://exemple.fr"));
    }
    [Fact]
    public async Task F060_hors_ligne_n_est_pas_une_adresse_morte() { using var p = new LinkProbe(new Fake(_ => throw new HttpRequestException("x"))); Assert.Equal("unreachable", await p.Check("https://exemple.fr")); Assert.Equal("gone", await p.Check("javascript:alert(1)")); }

    [Fact]
    public void F062_apercu_page_du_projet_isolee_par_en_tete()
    {
        Put("module/web/w1/index.html"); Put("module/index.html"); var r = new LocalRouter(); r.Map("module", Path.Combine(_d, "module")); var a = r.Handle(LocalRouter.Origin + "/module/web/w1/index.html").Headers; Assert.Contains("sandbox allow-scripts", a); Assert.DoesNotContain("same-origin", a); Assert.DoesNotContain("sandbox", r.Handle(LocalRouter.Origin + "/module/index.html").Headers);
    }
    [Fact]
    public void F060_annuler_un_reglage_garde_les_documents()
    {
        var root = (JsonObject)JsonNode.Parse("""{"course":{"title":"A"},"slides":{"s1":{}}}""")!; var u = new UndoStack(root); u.Do("action.course", r => r["course"]!["title"] = "B"); root["course"]!["docs"] = new JsonArray(1); root["slides"]!["s1"]!["web"] = new JsonArray(2); u.Undo(); Assert.Equal(("A", 1, 1), ((string)root["course"]!["title"]!, ((JsonArray)root["course"]!["docs"]!).Count, ((JsonArray)root["slides"]!["s1"]!["web"]!).Count));
    }
}
