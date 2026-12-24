using System.IO.Pipes;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Xml.Linq;
using Loriot.AddIn;
using Loriot.Ipc;
using Xunit;

namespace Loriot.Ipc.Tests;

public class MiniJsonTests
{
    [Fact]
    public void AllerRetour_conserve_ordre_et_valeurs()
    {
        var src = "{\"b\":1,\"a\":[true,false,null,\"x\\n\\u00e9\"],\"c\":{\"d\":-2.5}}";
        var o = (JsonObj)MiniJson.Parse(src)!;
        Assert.Equal(src.Replace("\\u00e9", "é"), MiniJson.Serialize(o));
    }

    [Theory]
    [InlineData("{")]
    [InlineData("[1,]")]
    [InlineData("{\"a\":1} x")]
    [InlineData("\"\u0001\"")]
    public void Json_invalide_rejete(string s) => Assert.Throws<FormatException>(() => MiniJson.Parse(s));

    [Fact]
    public void Profondeur_bornee()
    {
        var s = new string('[', 200) + new string(']', 200);
        Assert.Throws<FormatException>(() => MiniJson.Parse(s));
    }

    [Fact]
    public void Separateurs_de_ligne_echappes() =>
        Assert.Equal("\"a\\u2028b\"", MiniJson.Serialize("a\u2028b"));
}

public class FramingTests
{
    [Fact]
    public void Trame_aller_retour()
    {
        var ms = new MemoryStream();
        Framing.Write(ms, "{\"x\":\"é\"}");
        Framing.Write(ms, "{}");
        ms.Position = 0;
        Assert.Equal("{\"x\":\"é\"}", Framing.Read(ms));
        Assert.Equal("{}", Framing.Read(ms));
        Assert.Null(Framing.Read(ms));
    }

    [Fact]
    public void Longueur_aberrante_refusee()
    {
        var ms = new MemoryStream(new byte[] { 0xFF, 0xFF, 0xFF, 0x7F, 1 });
        Assert.Throws<InvalidDataException>(() => Framing.Read(ms));
    }

    [Fact]
    public void Trame_tronquee_detectee()
    {
        var ms = new MemoryStream(new byte[] { 10, 0, 0, 0, 1, 2 });
        Assert.Throws<EndOfStreamException>(() => Framing.Read(ms));
    }
}

public class MessagesTests
{
    [Fact]
    public void Nom_du_canal_stable_et_independant_de_GetHashCode()
    {
        var a = PipeNaming.ForSid("S-1-5-21-1-2-3-1001");
        Assert.Equal(a, PipeNaming.ForSid("S-1-5-21-1-2-3-1001"));
        Assert.Matches("^loriot-[0-9a-f]{16}$", a);
        Assert.NotEqual(a, PipeNaming.ForSid("S-1-5-21-1-2-3-1002"));
    }

    [Fact]
    public void HostEvent_aller_retour()
    {
        var e = new HostEvent { Kind = HostEventKinds.SelectionChanged, PresentationFullName = "C:\\é\\a.pptx", ActiveSlideId = 257,
            SlideIds = { 256, 257, 300 }, SelectedSlideIds = { 257 }, SelectedShapeIds = { 4, 5 }, Seq = 9, ReadOnly = true };
        var m = RpcMessage.Parse(RpcMessage.Notification(Methods.HostEvent, e.ToJson()).Serialize());
        Assert.True(m.IsNotification);
        var e2 = HostEvent.FromJson(m.Params!);
        Assert.Equal(e.SlideIds, e2.SlideIds);
        Assert.Equal(e.SelectedShapeIds, e2.SelectedShapeIds);
        Assert.Equal(e.PresentationFullName, e2.PresentationFullName);
        Assert.True(e2.ReadOnly);
    }

    [Fact]
    public void Hello_et_reponse()
    {
        var h = new HostHello { Pid = 12, Hwnd = 0x1234, HostBuild = "17925", HostUiLcid = 1036, HostUiLanguage = "fr-FR", SessionToken = "t", Bitness = 64 };
        var back = HostHello.FromJson((JsonObj)MiniJson.Parse(MiniJson.Serialize(h.ToJson()))!);
        Assert.Equal(1036, back.HostUiLcid);
        Assert.Equal("fr-FR", back.HostUiLanguage);
        Assert.Equal(0x1234, back.Hwnd);
        var r = RpcMessage.Parse(RpcMessage.Response(3, new HostHelloResult { AppPid = 77, SessionToken = "t" }.ToJson()).Serialize());
        Assert.True(r.IsResponse);
        Assert.Equal(77, HostHelloResult.FromJson((JsonObj)r.Result!).AppPid);
    }

    [Fact]
    public void Erreur_rpc()
    {
        var m = RpcMessage.Parse(RpcMessage.Error(4, RpcErrors.Unauthorized, "jeton").Serialize());
        Assert.Equal(RpcErrors.Unauthorized, m.ErrorCode);
    }

    [Fact]
    public void UiState_omet_les_champs_nuls()
    {
        var s = new UiState { Theme = Themes.HighContrastDark, Commands = { new CommandState { CommandId = "cmdPublish", Enabled = false } } };
        var json = MiniJson.Serialize(s.ToJson());
        Assert.DoesNotContain("label", json);
        var back = UiState.FromJson((JsonObj)MiniJson.Parse(json)!);
        Assert.False(back.Commands[0].Enabled);
        Assert.Equal("monochrome-sombre", Themes.ImageFolder(back.Theme!));
    }

    [Fact]
    public async Task Echange_sur_flux_duplex_reel()
    {
        // Les canaux nommés .NET fonctionnent aussi sous Linux (socket de domaine) : même code de trames.
        var name = "loriot-test-" + Guid.NewGuid().ToString("N")[..8];
        using var server = new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
        var t = Task.Run(async () =>
        {
            await server.WaitForConnectionAsync();
            var req = RpcMessage.Parse((await Framing.ReadAsync(server, default))!);
            await Framing.WriteAsync(server, RpcMessage.Response(req.Id!.Value, new HostHelloResult { AppPid = 5 }.ToJson()).Serialize(), default);
        });
        using var client = new NamedPipeClientStream(".", name, PipeDirection.InOut);
        client.Connect(2000);
        Framing.Write(client, RpcMessage.Request(1, Methods.HostHello, new HostHello().ToJson()).Serialize());
        var resp = RpcMessage.Parse(Framing.Read(client)!);
        Assert.Equal(5, HostHelloResult.FromJson((JsonObj)resp.Result!).AppPid);
        await t.WaitAsync(TimeSpan.FromSeconds(2));
    }
}

public class RibbonTests
{
    private static XDocument Xml() => XDocument.Parse(RibbonModel.BuildXml());

    [Fact]
    public void F180_ruban_bien_forme_identifiants_uniques_et_keytips_partout()
    {
        var x = Xml();
        var ns = (XNamespace)RibbonModel.Ns;
        var ids = x.Descendants().Select(e => (string?)e.Attribute("id")).Where(i => i != null).ToList();
        Assert.Equal(ids.Count, ids.Distinct().Count());
        foreach (var e in x.Descendants().Where(e => e.Name.LocalName is "button" or "toggleButton" or "menu" or "dynamicMenu" or "splitButton" or "group" or "tab"))
        {
            // Le bouton intérieur d'un splitButton hérite de la touche du splitButton.
            if (e.Parent?.Name.LocalName == "splitButton") continue;
            if (e.Name.LocalName == "menu" && e.Parent?.Name.LocalName == "splitButton") continue;
            Assert.False(string.IsNullOrEmpty((string?)e.Attribute("keytip")), "keytip manquant : " + e.Attribute("id"));
        }
        Assert.Equal("Eapsilon", (string?)x.Descendants(ns + "tab").Single().Attribute("label"));
    }

    [Fact]
    public void Keytips_sans_prefixe_commun_par_espace_de_noms()
    {
        // Espace de l'onglet : groupes + contrôles de premier niveau ; puis chaque menu.
        var x = Xml();
        foreach (var container in x.Descendants().Where(e => e.Name.LocalName is "tab" or "menu"))
        {
            var keys = new List<string>();
            IEnumerable<XElement> children = container.Name.LocalName == "tab"
                ? container.Elements().SelectMany(g => g.Elements().Prepend(g))
                : container.Elements();
            foreach (var c in children)
            {
                var kt = (string?)c.Attribute("keytip");
                if (kt != null) keys.Add(kt);
            }
            Assert.Equal(keys.Count, keys.Distinct().Count());
            foreach (var a in keys) foreach (var b in keys)
                if (a != b) Assert.False(b.StartsWith(a, StringComparison.Ordinal), $"préfixe commun {a}/{b} dans {container.Attribute("id")}");
        }
        Assert.Equal(2, RibbonModel.TabKeytip.Length);
    }

    [Fact]
    public void Callbacks_du_xml_existent_dans_Connect()
    {
        var src = File.ReadAllText(Path.Combine(SrcDir(), "dotnet", "Loriot.AddIn", "Connect.cs"));
        var x = RibbonModel.BuildXml();
        var called = System.Text.RegularExpressions.Regex.Matches(x, "(?:on[A-Z]\\w+|get[A-Z]\\w+|loadImage)=\"(\\w+)\"").Select(m => m.Groups[1].Value).Distinct().ToList();
        Assert.True(called.Count >= 9, string.Join(", ", called)); foreach (var cb in called) Assert.Matches("public [\\w?]+ " + cb + "\\(", src);
    }

    [Fact]
    public void T7_etat_de_secours_avant_lancement_de_l_application()
    {
        var c = new RibbonStateCache();
        c.SetHostLanguage(1036);
        Assert.False(c.ReceivedFromApp);
        Assert.Equal("Réglages des diapositives", c.Label("cmdSlideSettings"));
        Assert.True(c.Visible("cmdPublish"));
        Assert.True(c.Visible("cmdDocuments"));
        Assert.True(c.Visible("grpVoice")); Assert.True(c.Visible("grpAi"));
        Assert.True(c.Visible("grpVerify"));
        Assert.False(c.Enabled("cmdPublish"));        // aucune présentation ouverte
        Assert.True(c.Enabled("cmdHome"));
        Assert.Contains("présentation", c.Supertip("cmdPublish"));
        c.SetHasPresentation(true);
        Assert.True(c.Enabled("cmdPublish"));
        c.SetHostLanguage(1033);
        Assert.Equal("Slide settings", c.Label("cmdSlideSettings"));
        c.SetHostLanguage(1031);                       // allemand non pris en charge ⇒ anglais (F-186)
        Assert.Equal("Publish", c.Label("cmdPublish"));
    }

    [Fact]
    public void Ui_state_differentiel_et_theme()
    {
        var c = new RibbonStateCache();
        var ids = c.Apply(new UiState { Commands = { new CommandState { CommandId = "cmdNavigationType", Label = "Navigation : limitée" } } });
        Assert.Equal(new[] { "cmdNavigationType" }, ids);
        Assert.Equal("Navigation : limitée", c.Label("cmdNavigationType"));
        Assert.Null(c.Apply(new UiState { Theme = Themes.Dark }));    // thème ⇒ Invalidate() complet
        Assert.Equal(Themes.Dark, c.Theme);
        c.Apply(new UiState { Commands = { new CommandState { CommandId = "cmdFidelity", ImageKey = "gauge-nonpris", Supertip = "8 éléments à revoir" } } });
        Assert.Equal("gauge-nonpris", c.ImageKey("cmdFidelity"));
        c.SetAppRelaunching(true);
        Assert.Equal("8 éléments à revoir", c.Supertip("cmdFidelity"));
        Assert.Contains("redémarre", c.Supertip("cmdCheck"));
    }

    [Theory]
    [InlineData(96u, 100)]
    [InlineData(120u, 125)]
    [InlineData(144u, 150)]
    [InlineData(168u, 175)]
    [InlineData(192u, 200)]
    [InlineData(240u, 250)]
    [InlineData(300u, 250)]
    public void Echelle_selon_ppp(uint dpi, int scale) => Assert.Equal(scale, RibbonImages.ScaleForDpi(dpi));

    [Fact]
    public void Toutes_les_images_du_ruban_sont_incorporees_dans_le_complement()
    {
        var dll = Path.Combine(SrcDir(), "dotnet", "Loriot.AddIn", "bin", "Release", "net48", "Loriot.AddIn.dll");
        if (!File.Exists(dll)) dll = Path.Combine(SrcDir(), "dotnet", "Loriot.AddIn", "bin", "Debug", "net48", "Loriot.AddIn.dll");
        Assert.True(File.Exists(dll), "compiler d'abord Loriot.AddIn");
        using var pe = new PEReader(File.OpenRead(dll));
        var md = pe.GetMetadataReader();
        var names = md.ManifestResources.Select(h => md.GetString(md.GetManifestResource(h).Name)).ToHashSet();
        foreach (var theme in new[] { Themes.Light, Themes.Dark, Themes.HighContrastLight, Themes.HighContrastDark })
            foreach (var cmd in RibbonModel.Commands.Where(c => c.ImageKey.Length > 0))
                foreach (var dpi in new uint[] { 96, 120, 144, 168, 192, 240 })
                    Assert.Contains(RibbonImages.ResourceName(cmd.ImageKey, theme, cmd.Large && cmd.Parent == null, dpi), names);
        foreach (var k in new[] { "gauge-exact", "gauge-approche", "gauge-remplace", "gauge-nonpris" })
            Assert.Contains(RibbonImages.ResourceName(k, Themes.Light, true, 96), names);
    }

    internal static string SrcDir()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (d != null && !File.Exists(Path.Combine(d.FullName, "global.json"))) d = d.Parent;
        return d!.FullName;
    }
}
