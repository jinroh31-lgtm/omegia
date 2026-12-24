using System.IO.Pipes;
using System.Text.Json.Nodes;
using Loriot.App;
using Loriot.Ipc;
using Loriot.Project;
using Xunit;

namespace Loriot.App.Tests;

public class SlideSettingsTests
{
    private static (ProjectDocument, SlideSettingsService) Doc(int n = 8)
    {
        var d = ProjectDocument.New("p", "a.pptx", "A");
        d.SyncSlideOrder(Enumerable.Range(1, n).Select(i => (long)(255 + i)).ToList());
        return (d, new SlideSettingsService(d));
    }

    [Fact]
    public void Chaque_ecriture_annoncee_a_un_libelle()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory); while (d != null && !File.Exists(Path.Combine(d.FullName, "Loriot.sln"))) d = d.Parent; if (d == null) return;
        var code = File.ReadAllText(Path.Combine(d.FullName, "dotnet/Loriot.HostBridge.Core/HostGatewayCore.cs"));
        var kinds = System.Text.RegularExpressions.Regex.Matches(code, "Write\\(\"(\\w+)\"").Select(m => m.Groups[1].Value).Distinct().ToList(); Assert.Contains("insertVideo", kinds);
        foreach (var l in new[] { "fr", "en" }) { var t = File.ReadAllText(Path.Combine(d.FullName, $"dotnet/Loriot.App.Core/Strings/{l}.json")); foreach (var k in kinds) Assert.Contains($"\"host.write.{k}\"", t); }
    }

    [Fact]
    public void F049_2_cinq_diapositives_aux_durees_differentes_recoivent_la_saisie_et_les_valeurs_mixtes_disparaissent()
    {
        var (d, svc) = Doc();
        var keys = new[] { "s256", "s257", "s258", "s259", "s260" };
        for (var i = 0; i < 5; i++) svc.Set(new[] { keys[i] }, "advance.afterMs", JsonValue.Create(1000 * (i + 1)));
        var before = svc.Get(keys, "advance.afterMs");
        Assert.True(before.Mixed);
        Assert.Equal(5, before.Distinct.Count);
        Assert.True(svc.Set(keys, "advance.afterMs", JsonValue.Create(4000)));
        var after = svc.Get(keys, "advance.afterMs");
        Assert.False(after.Mixed);
        Assert.Equal(4000, (int)after.Value!);
        foreach (var k in keys) Assert.Equal(4000, (int)d.Slide(k)["advance"]!["afterMs"]!);
        // une seule entrée d'annulation pour la saisie groupée
        Assert.True(svc.Undo.Undo());
        Assert.True(svc.Get(keys, "advance.afterMs").Mixed);
    }

    [Fact]
    public void F049_1_suivi_continu_de_la_presentation()
    {
        var (d, svc) = Doc(3);
        svc.Set(new[] { "s257" }, "titleOverride", JsonValue.Create("Les 5 moments"));
        var r = svc.Follow(new long[] { 256, 300, 257 });
        Assert.Equal(new[] { "s300" }, r.Added);
        Assert.Equal(new[] { "s258" }, r.Removed);
        Assert.Equal("Les 5 moments", (string?)d.Slide("s257")["titleOverride"]);
        Assert.True(svc.Follow(new long[] { 257, 256, 300 }).Moved);
        Assert.Equal(new[] { "s257", "s256", "s300" }, d.Slides.Select(k => k.Key));
    }

    [Fact]
    public void Mode_d_avancement_coherent_et_duree_estimee()
    {
        var (d, svc) = Doc(3);
        svc.Set(new[] { "s256" }, "advance.mode", JsonValue.Create("auto"));
        Assert.False((bool)d.Slide("s256")["advance"]!["onClick"]!);
        svc.Set(new[] { "s256", "s257" }, "advance.afterMs", JsonValue.Create(60000));
        svc.Set(new[] { "s258" }, "hidden", JsonValue.Create(true));
        Assert.Equal(TimeSpan.FromMinutes(2), svc.EstimatedDuration());
        Assert.Equal(1, svc.HiddenCount);
        Assert.Equal("2 min 00 s", SlideSettingsService.FormatDuration(svc.EstimatedDuration()));
    }

    [Fact]
    public void F198_1_suite_aleatoire_de_50_actions_annulees_puis_retablies_etat_identique()
    {
        for (var seed = 0; seed < 20; seed++)
        {
            var rnd = new Random(seed);
            var (d, svc) = Doc(10);
            var keys = d.Slides.Select(k => k.Key).ToList();
            var done = 0;
            for (var i = 0; i < 50; i++)
            {
                var sel = keys.OrderBy(_ => rnd.Next()).Take(rnd.Next(1, 5)).ToList();
                var field = SlideSettingsService.Fields[rnd.Next(SlideSettingsService.Fields.Length)];
                JsonNode? v = field switch
                {
                    "titleOverride" => JsonValue.Create("T" + rnd.Next(100)),
                    "hidden" or "locked" => JsonValue.Create(rnd.Next(2) == 0),
                    "advance.mode" => JsonValue.Create(new[] { "click", "auto", "both", "none" }[rnd.Next(4)]),
                    "advance.afterMs" => JsonValue.Create(rnd.Next(1, 60) * 1000),
                    "stateOnReturn" => JsonValue.Create(rnd.Next(2) == 0 ? "final" : "initial"),
                    _ => new JsonObject { ["kind"] = "slide", ["slide"] = keys[rnd.Next(keys.Count)] },
                };
                if (svc.Set(sel, field, v)) done++;
            }
            var final = DeterministicJson.ToText(d.Root);
            for (var i = 0; i < done; i++) Assert.True(svc.Undo.Undo());
            Assert.False(svc.Undo.CanUndo);
            for (var i = 0; i < done; i++) Assert.True(svc.Undo.Redo());
            Assert.Equal(final, DeterministicJson.ToText(d.Root));
        }
    }
}

public class PreferencesAndStringsTests
{
    [Fact]
    public void F186_1_hote_en_francais_interface_entierement_en_francais()
    {
        Assert.Equal("fr", Strings.Resolve("host", 1036));
        Assert.Equal("fr", Strings.Resolve("host", 0x0C0C)); // français (Canada)
        Assert.Equal("en", Strings.Resolve("host", 1031));   // langue non prise en charge ⇒ anglais
        var fr = Strings.For("fr"); var en = Strings.For("en");
        Assert.Equal(fr.Keys.OrderBy(x => x), en.Keys.OrderBy(x => x));
        // balayage des chaînes non traduites : aucune valeur vide ni égale à sa clé, aucune anglaise identique en français
        foreach (var k in fr.Keys)
        {
            Assert.NotEqual(k, fr[k]); Assert.False(string.IsNullOrWhiteSpace(fr[k]));
            if (k is not "app.name" && !k.StartsWith("ribbon.cmdNavigationType") && fr[k].Length > 12) Assert.NotEqual(en[k], fr[k]);
        }
        // ruban : chaque commande livrée a un libellé français dans le catalogue de chaînes
        var b = new RibbonStateBuilder();
        foreach (var c in b.Full(new AppRibbonContext(true, false, "limited", null, "desktop", Themes.Light), fr).Where(c => c.Visible))
            Assert.False(string.IsNullOrEmpty(c.Label), c.CommandId);
    }

    [Fact]
    public void F186_preferences_corrompues_valeurs_par_defaut_et_copie_conservee_import_export()
    {
        var dir = Path.Combine(Path.GetTempPath(), "eaps-prefs-" + Guid.NewGuid().ToString("N")[..6]);
        Directory.CreateDirectory(dir);
        File.WriteAllText(Preferences.PathIn(dir), "{ pas du json");
        var p = Preferences.Load(dir);
        Assert.Equal("host", p.Language);
        Assert.NotNull(p.CorruptBackup); Assert.True(File.Exists(p.CorruptBackup));
        p.Language = "fr"; p.AutosaveMinutes = 2; p.Touch(@"C:\a.pptx"); p.Save(dir);
        Assert.Equal("fr", Preferences.Load(dir).Language);
        var exp = Path.Combine(dir, "export.json"); p.Export(exp);
        Assert.Equal(2, Preferences.Import(exp).AutosaveMinutes);
        Assert.Equal(new[] { @"C:\a.pptx" }, p.PruneRecent(_ => false)); // travail récent supprimé : retiré de la liste
        Directory.Delete(dir, true);
    }

    [Fact]
    public void F181_2_editeur_de_test_ajoute_au_cadre_son_type_apparait_dans_l_accueil()
    {
        var dir = Path.Combine(Path.GetTempPath(), "eaps-editors-" + Guid.NewGuid().ToString("N")[..6]);
        Directory.CreateDirectory(dir);
        Assert.Equal(new[] { "course" }, EditorCatalog.Discover(dir, l => l == 1).Select(t => t.Id));
        File.WriteAllText(Path.Combine(dir, "test.json"), """{"format":"eapsilon.editor","id":"test","label":{"fr":"Contenu de test","en":"Test content"},"lot":1}""");
        File.WriteAllText(Path.Combine(dir, "quiz.json"), """{"format":"eapsilon.editor","id":"quiz","label":{"fr":"Quiz"},"lot":3}""");
        var types = EditorCatalog.Discover(dir, l => l == 1);
        Assert.Equal(new[] { "course", "test" }, types.Select(t => t.Id)); // quiz (L3) non livré : absent (D-12)
        Assert.Equal(new[] { "course" }, EditorCatalog.Discover(dir, l => l == 1, safeMode: true).Select(t => t.Id));
        Directory.Delete(dir, true);
    }
}

public class RibbonStateTests
{
    [Fact]
    public void Etat_du_ruban_libelle_dynamique_fidelite_et_lots()
    {
        var b = new RibbonStateBuilder(); var fr = Strings.For("fr");
        var ctx = new AppRibbonContext(true, false, "limited", (142, 5, 2, 1), "desktop", Themes.Light);
        var full = b.Full(ctx, fr).ToDictionary(c => c.CommandId);
        Assert.Equal("Navigation : limitée", full["cmdNavigationType"].Label);
        Assert.Equal("gauge-nonpris", full["cmdFidelity"].ImageKey);
        Assert.Contains("8 éléments à revoir", full["cmdFidelity"].Supertip);
        Assert.True(full["cmdNarration"].Visible); Assert.True(full["cmdDocuments"].Visible); Assert.True(full["grpAi"].Visible);
        Assert.True(full["tglDeviceDesktop"].Pressed);
        var none = b.Full(ctx with { HasPresentation = false }, fr).ToDictionary(c => c.CommandId);
        Assert.False(none["cmdPublish"].Enabled); Assert.True(none["cmdHome"].Enabled);
        var ro = b.Full(ctx with { ReadOnly = true }, fr).ToDictionary(c => c.CommandId);
        Assert.True(ro["cmdPublish"].Enabled);
        Assert.Equal("gauge-approche", RibbonStateBuilder.FidelityImage((1, 1, 0, 0)));
        Assert.Equal("gauge-remplace", RibbonStateBuilder.FidelityImage((1, 1, 1, 0)));
    }

    [Fact]
    public void Envoi_differentiel()
    {
        var b = new RibbonStateBuilder(); var fr = Strings.For("fr");
        var ctx = new AppRibbonContext(true, false, "free", null, "desktop", Themes.Light);
        var first = b.Diff(ctx, fr)!;
        Assert.Equal(Themes.Light, first.Theme);
        Assert.True(first.Commands.Count > 30);
        Assert.Null(b.Diff(ctx, fr));
        var second = b.Diff(ctx with { Navigation = "limited" }, fr)!;
        Assert.Null(second.Theme);
        Assert.Equal(new[] { "cmdNavigationType" }, second.Commands.Select(c => c.CommandId));
        var third = b.Diff(ctx with { Navigation = "limited", Theme = Themes.HighContrastDark }, fr)!;
        Assert.Equal(Themes.HighContrastDark, third.Theme);
    }
}

public class IpcSessionTests
{
    private sealed class H : IAppHandlers
    {
        public readonly List<string> Log = new();
        public TaskCompletionSource Hello = new(), Event = new(), Command = new(), Disc = new();
        public void OnHello(HostHello hello, IpcServerSession s) { Log.Add("hello " + hello.HostBuild); Hello.TrySetResult(); }
        public void OnHostEvent(HostEvent ev, IpcServerSession s) { Log.Add("event " + ev.Kind); Event.TrySetResult(); }
        public void OnCommand(UiCommand c, IpcServerSession s) { Log.Add("command " + c.CommandId); Command.TrySetResult(); }
        public void OnDisconnected(IpcServerSession s) { Log.Add("disconnected"); Disc.TrySetResult(); }
    }

    private static (NamedPipeServerStream, NamedPipeClientStream) Pair()
    {
        var name = "loriot-t-" + Guid.NewGuid().ToString("N")[..8];
        var srv = new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
        var cli = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous);
        var w = srv.WaitForConnectionAsync(); cli.Connect(2000); w.Wait(2000);
        return (srv, cli);
    }

    [Fact]
    public async Task Jeton_invalide_refuse()
    {
        var (srv, cli) = Pair(); var h = new H();
        var run = new IpcServerSession(srv, "bon-jeton", 42, h).RunAsync(default);
        await Framing.WriteAsync(cli, RpcMessage.Request(1, Methods.HostHello, new HostHello { SessionToken = "mauvais" }.ToJson()).Serialize(), default);
        var resp = RpcMessage.Parse((await Framing.ReadAsync(cli, default))!);
        Assert.Equal(RpcErrors.Unauthorized, resp.ErrorCode);
        await run.WaitAsync(TimeSpan.FromSeconds(3));
        Assert.DoesNotContain(h.Log, l => l.StartsWith("hello"));
        srv.Dispose(); cli.Dispose();
    }

    [Fact]
    public async Task F180_commande_du_ruban_jusqu_a_l_application_et_etat_pousse_en_retour()
    {
        var (srv, cli) = Pair(); var h = new H();
        var session = new IpcServerSession(srv, "t", 4242, h);
        var run = session.RunAsync(default);
        await Framing.WriteAsync(cli, RpcMessage.Request(1, Methods.HostHello, new HostHello { SessionToken = "t", HostBuild = "17925", StartedByAutomation = true }.ToJson()).Serialize(), default);
        var resp = RpcMessage.Parse((await Framing.ReadAsync(cli, default))!);
        Assert.Equal(4242, HostHelloResult.FromJson((JsonObj)resp.Result!).AppPid);
        await h.Hello.Task.WaitAsync(TimeSpan.FromSeconds(2));
        Assert.True(session.Hello!.StartedByAutomation);
        await Framing.WriteAsync(cli, RpcMessage.Notification(Methods.HostEvent, new HostEvent { Kind = HostEventKinds.SelectionChanged, Seq = 1 }.ToJson()).Serialize(), default);
        await Framing.WriteAsync(cli, RpcMessage.Notification(Methods.UiCommand, new UiCommand { CommandId = "cmdPublish" }.ToJson()).Serialize(), default);
        await h.Command.Task.WaitAsync(TimeSpan.FromSeconds(2));
        await session.PushUiState(new UiState { Commands = { new CommandState { CommandId = "cmdNavigationType", Label = "Navigation : limitée" } } });
        var pushed = RpcMessage.Parse((await Framing.ReadAsync(cli, default))!);
        Assert.Equal(Methods.UiState, pushed.Method);
        Assert.Equal("Navigation : limitée", UiState.FromJson(pushed.Params!).Commands[0].Label);
        // surveillance : le client répond au ping
        var ping = session.PingAsync(TimeSpan.FromSeconds(2));
        var req = RpcMessage.Parse((await Framing.ReadAsync(cli, default))!);
        await Framing.WriteAsync(cli, RpcMessage.Response(req.Id!.Value, new JsonObj().Set("ok", true)).Serialize(), default);
        Assert.True(await ping);
        Assert.Equal(new[] { "hello 17925", "event selectionChanged", "command cmdPublish" }, h.Log);
        cli.Dispose();
        await h.Disc.Task.WaitAsync(TimeSpan.FromSeconds(2)); // complément disparu : l'application le constate sans planter
        await run;
        srv.Dispose();
    }

    [Fact]
    public void Suivi_de_l_hote_ordre_des_evenements_et_sortie_de_diapositive()
    {
        var t = new HostTracker();
        var left = new List<long>(); var lists = 0; var closing = 0;
        t.SlideLeft += id => left.Add(id); t.SlideListChanged += _ => lists++; t.PresentationClosing += _ => closing++;
        HostEvent E(long seq, long active, params long[] ids) => new() { Kind = HostEventKinds.SelectionChanged, Seq = seq, PresentationFullName = "a.pptx", ActiveSlideId = active, SlideIds = ids.ToList() };
        Assert.True(t.Apply(E(1, 256, 256, 257)));
        Assert.Equal(new long[] { 256 }, t.Selection); t.Select(new long[] { 257 }, 256); Assert.Equal(new long[] { 257 }, t.Selection);   // rien de sélectionné : la diapositive affichée compte
        Assert.True(t.Apply(E(2, 257, 256, 257)));
        Assert.False(t.Apply(E(2, 256, 256))); // événement en retard ignoré
        Assert.Equal(new long[] { 256 }, left);
        t.Apply(E(3, 257, 256, 257, 300));
        Assert.Equal(2, lists);
        t.Apply(new HostEvent { Kind = HostEventKinds.PresentationClosing, Seq = 4 });
        Assert.Equal(1, closing);
        // copie sans fenêtre refermée (livre) : la présentation de l'auteur reste ouverte
        t.Apply(new HostEvent { Kind = HostEventKinds.PresentationClosed, Seq = 5, PresentationFullName = "a.pptx", ActiveSlideId = 257, SlideIds = new() { 256, 257, 300 } }); Assert.Equal("a.pptx", t.Presentation); Assert.Equal(3, t.SlideIds.Count);
        t.Apply(new HostEvent { Kind = HostEventKinds.PresentationClosed, Seq = 6 }); Assert.Null(t.Presentation);
    }
}

public class HostAdvanceTests
{
    static (Loriot.Project.ProjectDocument, SettingsPageController, List<System.Text.Json.Nodes.JsonObject>) Make()
    {
        var model = System.Text.Json.Nodes.JsonNode.Parse("""{"slides":[{"key":"s1","transition":{"advance":{"onClick":true}}},{"key":"s2","transition":{"advance":{"onClick":false,"afterMs":3000}}}]}""")!.AsObject();
        var doc = ProjectDocument.New("11111111-1111-1111-1111-111111111111", "x.pptx", "x"); var posts = new List<System.Text.Json.Nodes.JsonObject>();
        var c = new SettingsPageController(doc, () => model, Strings.For("fr")); c.Post += posts.Add;
        c.OnHostSlides(new long[] { 1, 2 }); return (doc, c, posts);
    }
    [Fact] public void Premiere_ouverture_sans_message_et_avancement_PowerPoint_affiche()
    {
        var (doc, c, posts) = Make(); var st = posts[^1];
        Assert.Empty(st["notices"]!.AsArray()); Assert.Equal("click", (string)st["slides"]![0]!["mode"]!);
        Assert.Equal("auto", (string)st["slides"]![1]!["mode"]!); Assert.Equal(3000, (long)st["slides"]![1]!["afterMs"]!);
        Assert.Null(doc.Slides["s2"]!["advance"]); // rien d'écrit : la publication suit PowerPoint
        c.OnHostSlides(new long[] { 1, 2, 3 }); Assert.Single(posts[^1]["notices"]!.AsArray());
    }
    [Fact] public void Modifier_la_duree_rend_l_avancement_explicite()
    {
        var (doc, c, _) = Make(); c.Service.Set(new[] { "s2" }, "advance.afterMs", 5000);
        Assert.Equal("auto", (string)doc.Slides["s2"]!["advance"]!["mode"]!); Assert.Equal(5000, (int)doc.Slides["s2"]!["advance"]!["afterMs"]!);
    }
}
