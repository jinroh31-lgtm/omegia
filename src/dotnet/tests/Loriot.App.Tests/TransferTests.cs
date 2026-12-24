using System.Text.Json.Nodes;
using Loriot.App.Ai;
using Xunit;

namespace Loriot.App.Tests;

public sealed class TransferTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "envoi-" + Guid.NewGuid().ToString("N")); public TransferTests() => Directory.CreateDirectory(_dir); public void Dispose() => Directory.Delete(_dir, true);
    private string Module() { var m = Path.Combine(_dir, "Été à vélo - module"); Directory.CreateDirectory(Path.Combine(m, "data", "s")); File.WriteAllText(Path.Combine(m, "index.html"), "x"); File.WriteAllText(Path.Combine(m, "data", "s", "s1.js"), "é"); File.WriteAllText(Path.Combine(m, "LORIOT-MANIFEST.json"), "{}"); return m; }
    private static JsonObject Srv(string? id = null, string host = "ftp.exemple.fr", string proto = "sftp") { var o = new JsonObject { ["name"] = "Mon site", ["protocol"] = proto, ["host"] = host, ["port"] = 22, ["user"] = "alix", ["folder"] = "www", ["web"] = "https://exemple.fr/cours/" }; if (id != null) o["id"] = id; return o; }

    [Fact]
    public void F150_plan_page_d_entree_en_dernier_et_adresse_web()
    {
        var p = Transfer.Plan(Module(), null); Assert.Equal(new[] { "Ete-a-velo-module/data/s/s1.js", "Ete-a-velo-module/index.html" }, p.Select(x => x.Remote)); var a = ServerAccount.From(Srv())!;
        Assert.Equal("https://exemple.fr/cours/Ete-a-velo-module/", Transfer.WebAddress(a, p)); Assert.Equal("https://exemple.fr/cours/m.zip", Transfer.WebAddress(a, Transfer.Plan("m", "/x/m.zip")));
    }
    [Theory]
    [InlineData("sftp://ftp.exemple.fr/", "ftp.exemple.fr")]
    [InlineData("10.0.0.2", "10.0.0.2")]
    [InlineData("a b", null)]
    [InlineData("", null)]
    public void F150_adresse_du_serveur(string given, string? expected) => Assert.Equal(expected, ServerAccount.From(Srv(host: given))?.Host);

    [Fact]
    public async Task F150_compte_mot_de_passe_hors_du_fichier_et_empreinte_confirmee()
    {
        var vault = new MemorySecrets(); var posts = new List<JsonObject>(); var calls = new List<(string Key, int Files)>();
        var c = new ServersController(new ServerBook(_dir), vault, Strings.For("fr"), posts.Add) { Sender = (a, pw, f, _, _) => { calls.Add((a.HostKey, f.Count)); Assert.Equal("secret", pw); return a.HostKey == "SHA256:abc" ? Task.FromResult(f.Count) : throw new TransferException(a.HostKey.Length == 0 ? "newHost" : "changedHost", "SHA256:abc"); } };
        Task Do(string a, string? id = null, JsonObject? s = null, string? pw = null) => c.HandleAsync(new JsonObject { ["action"] = a, ["id"] = id, ["server"] = s, ["password"] = pw }, Module(), null, default);
        await Do("save", s: Srv(), pw: "secret"); var file = File.ReadAllText(Path.Combine(_dir, "serveurs.json")); Assert.DoesNotContain("secret", file); Assert.DoesNotContain(posts, p => p.ToJsonString().Contains("secret")); var id = (string)new ServerBook(_dir).List.Single().Id;
        await Do("send", id); Assert.Equal(id, (string?)posts[^1]["trust"]); Assert.Contains("SHA256:abc", (string?)posts[^1]["text"]); await Do("trust", id); Assert.Equal("https://exemple.fr/cours/Ete-a-velo-module/", (string?)posts[^1]["link"]); Assert.Equal(("SHA256:abc", 2), calls[^1]);
        // une autre adresse : ni l'empreinte ni le mot de passe ne suivent
        await Do("save", s: Srv(id, "autre.exemple.fr")); Assert.Equal("", new ServerBook(_dir).List.Single().HostKey); await Do("test", id); Assert.Contains("mot de passe", (string?)posts[^1]["text"]); Assert.Equal(2, calls.Count);
        await Do("remove", id); Assert.Empty(new ServerBook(_dir).List); Assert.Null(vault.Get("Omegia/serveur/" + id));
    }

    /// <summary>Contre de vrais serveurs locaux (LORIOT_SERVEURS=1) : dépôt, dossier absent, mauvais mot de passe, certificat non reconnu.</summary>
    [SkippableServers]
    public async Task F150_vrais_serveurs()
    {
        var plan = Transfer.Plan(Module(), null); ServerAccount A(string p, int port, string key = "", string folder = "www") => new("i", "n", p, "localhost", port, "alix", folder, "", key);
        async Task<TransferException> No(ServerAccount a, string pw = "secret") => await Assert.ThrowsAsync<TransferException>(() => Transfer.SendAsync(a, pw, plan, null, default));
        Assert.Equal(2, await Transfer.SendAsync(A("ftp", 2121), "secret", plan, null, default)); Assert.Equal(2, await Transfer.SendAsync(A("ftp", 2121), "secret", plan, null, default));
        Assert.Equal("auth", (await No(A("ftp", 2121), "faux")).Code); Assert.Equal("folder", (await No(A("ftp", 2121, folder: "absent"))).Code); if (Environment.GetEnvironmentVariable("SSL_CERT_FILE") != null) Assert.Equal(2, await Transfer.SendAsync(A("ftps", 2122), "secret", plan, null, default)); else Assert.Equal("certificate", (await No(A("ftps", 2122))).Code); Assert.Equal("unreachable", (await No(A("ftp", 2199))).Code); Assert.Equal("noTls", (await No(A("ftps", 2121))).Code);
        var n = await No(A("sftp", 2222)); Assert.Equal("newHost", n.Code); Assert.StartsWith("SHA256:", n.Detail); Assert.Equal(2, await Transfer.SendAsync(A("sftp", 2222, n.Detail), "secret", plan, null, default)); Assert.Equal("changedHost", (await No(A("sftp", 2222, "SHA256:x"))).Code); Assert.Equal("auth", (await No(A("sftp", 2222, n.Detail), "faux")).Code); Assert.Equal("folder", (await No(A("sftp", 2222, n.Detail, "absent"))).Code);
    }
    private sealed class SkippableServersAttribute : FactAttribute { public SkippableServersAttribute() { if (Environment.GetEnvironmentVariable("LORIOT_SERVEURS") != "1") Skip = "serveurs locaux non démarrés"; } }
}
