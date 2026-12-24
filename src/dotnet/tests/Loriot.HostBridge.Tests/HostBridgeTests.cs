using System.Collections.Concurrent;
using Loriot.HostBridge;
using Xunit;

namespace Loriot.HostBridge.Tests;

/// <summary>Objet du modèle objet simulé : propriétés et méthodes nommées comme celles de l'hôte.</summary>
public sealed class F
{
    public readonly Dictionary<string, object?> P = new(StringComparer.Ordinal);
    public readonly Dictionary<string, Func<object[], object?>> M = new(StringComparer.Ordinal);
    public F Set(string k, object? v) { P[k] = v; return this; }
    public F On(string k, Func<object[], object?> f) { M[k] = f; return this; }
    public static F Coll(IList<F> items) => new F().Set("Count", items.Count).On("Item", a => items[Convert.ToInt32(a[0]) - 1]);
}

public sealed class FakeInvoker : IComInvoker
{
    public readonly ConcurrentBag<int> Threads = new();
    public readonly List<string> Calls = new();
    public int RejectNext;
    private void Track(string what)
    {
        Threads.Add(Environment.CurrentManagedThreadId);
        lock (Calls) Calls.Add(what);
        if (RejectNext > 0) { RejectNext--; throw new System.Runtime.InteropServices.COMException("rejeté", HostGatewayCore.RpcCallRejected); }
    }
    public object? Get(object t, string p, params object[] a)
    {
        Track("get " + p);
        var f = (F)t;
        if (a.Length > 0 && f.M.TryGetValue(p, out var m)) return m(a);
        if (f.P.TryGetValue(p, out var v)) return v;
        if (f.M.TryGetValue(p, out var m2)) return m2(a);
        throw new MissingMemberException(p);
    }
    public object? Call(object t, string m, params object[] a)
    {
        Track("call " + m);
        var f = (F)t;
        return f.M.TryGetValue(m, out var fn) ? fn(a) : throw new MissingMethodException(m);
    }
    public void Set(object t, string p, object v) { Track("set " + p); ((F)t).P[p] = v; }
    public void Release(object? o) { }
}

public static class Om
{
    public static F Line(int start, int len, double top) => new F().Set("Start", start).Set("Length", len).Set("BoundLeft", 10.0).Set("BoundTop", top).Set("BoundWidth", 200.0).Set("BoundHeight", 20.0);
    public static F TextShape(int id, string name, string text)
    {
        // deux paragraphes : « Ligne un » (1..10) et « Ligne deux coupée » (11..), trois lignes au total
        var lines = new List<F> { Line(1, 10, 0), Line(11, 6, 20), Line(17, 12, 40) };
        var paras = new List<F> { new F().Set("Start", 1), new F().Set("Start", 11) };
        var tr = new F()
            .Set("Paragraphs", new F().Set("Count", 2))
            .On("Paragraphs", a => paras[Convert.ToInt32(a[0]) - 1])
            .Set("Lines", new F().Set("Count", 3))
            .On("Lines", a => lines[Convert.ToInt32(a[0]) - 1]);
        return Shape(id, name).Set("HasTextFrame", -1).Set("TextFrame2", new F().Set("TextRange", tr))
            .Set("TextFrame", new F().Set("TextRange", new F().Set("Text", text)));
    }
    public static F Shape(int id, string name) => new F().Set("Id", id).Set("Name", name).Set("ZOrderPosition", id).Set("Left", 10.0 * id).Set("Top", 5.0)
        .Set("Width", 100.0).Set("Height", 50.0).Set("Rotation", 0.0).Set("Visible", -1).Set("AlternativeText", "alt " + name).Set("Type", 1).Set("HasTextFrame", 0)
        .On("Select", _ => null).On("Export", _ => null);
    public static F Effect(F shape, int type, string name, int trigger, F? triggerShape = null) =>
        new F().Set("Shape", shape).Set("EffectType", type).Set("DisplayName", name).Set("Exit", 0).Set("Paragraph", 0)
            .Set("Timing", new F().Set("TriggerType", trigger).Set("TriggerDelayTime", 0.25).Set("Duration", 0.5).Set("RepeatCount", 1.0).Set("TriggerShape", triggerShape));
    public static F Slide(long id, int index, bool hidden, List<F> shapes, List<F> main, List<List<F>> inter)
    {
        var sh = F.Coll(shapes).Set("HasTitle", -1).Set("Title", shapes[0]);
        return new F().Set("SlideID", id).Set("SlideIndex", index).Set("Shapes", sh)
            .Set("SlideShowTransition", new F().Set("Hidden", hidden ? -1 : 0).Set("EntryEffect", 3844).Set("Duration", 0.7).Set("AdvanceOnClick", -1).Set("AdvanceOnTime", 0).Set("AdvanceTime", 0.0))
            .Set("TimeLine", new F().Set("MainSequence", F.Coll(main)).Set("InteractiveSequences", F.Coll(inter.Select(F.Coll).ToList())))
            .Set("NotesPage", new F().Set("Shapes", new F().On("Placeholders", _ => new F().Set("TextFrame", new F().Set("TextRange", new F().Set("Text", ""))))))
            .On("Export", _ => null);
    }

    public static (F app, F pres, F parts) Build(bool readOnly = false)
    {
        var t1 = TextShape(2, "Titre", "Ligne un Ligne deux coupée");
        var pic = Shape(3, "Photo");
        var btn = Shape(4, "Bouton");
        var s1 = Slide(256, 1, false, new() { t1, pic, btn }, new() { Effect(t1, 10, "Fondu", 1), Effect(pic, 2, "Balayage", 3) },
            new() { new() { Effect(pic, 5, "Rotation", 1, btn) } });
        var t2 = TextShape(2, "Titre 2", "Ligne un Ligne deux coupée");
        var s2 = Slide(300, 2, true, new() { t2 }, new(), new());
        var slides = new List<F> { s1, s2 };
        var slidesColl = F.Coll(slides).On("FindBySlideID", a => slides.First(s => Convert.ToInt64(s.P["SlideID"]) == Convert.ToInt64(a[0])));
        var partList = new List<F>();
        var parts = new F();
        parts.On("Item", a => partList[Convert.ToInt32(a[0]) - 1]).On("Add", a =>
        {
            var p = new F().Set("NamespaceURI", ((string)a[0]).Contains("urn:loriot:project:1") ? "urn:loriot:project:1" : "autre").Set("Xml", a[0]);
            p.On("Delete", _ => { partList.Remove(p); return null; });
            partList.Add(p); return p;
        });
        parts.P["Count"] = 0;
        parts.M["Count"] = _ => partList.Count;
        parts.P.Remove("Count");
        var pres = new F().Set("FullName", @"C:\cours\Hygiène.pptx").Set("ReadOnly", readOnly ? -1 : 0).Set("Slides", slidesColl)
            .Set("PageSetup", new F().Set("SlideWidth", 960.0).Set("SlideHeight", 540.0)).Set("CustomXMLParts", parts)
            .On("SaveCopyAs", _ => null).On("CreateVideo", _ => null).Set("CreateVideoStatus", 3);
        var view = new F().On("GotoSlide", _ => null);
        var app = new F().Set("Build", "17925").Set("Presentations", F.Coll(new List<F> { pres })).Set("ActiveWindow", new F().Set("View", view)).On("StartNewUndoEntry", _ => null);
        return (app, pres, parts);
    }
}

public class HostBridgeTests
{
    private static HostGatewayCore Gateway(FakeInvoker inv, F app, Func<HostBusyReason>? guard = null, List<HostWriteAnnouncement>? ann = null) =>
        new(inv, () => app, () => @"C:\cours\Hygiène.pptx", guard ?? (() => HostBusyReason.None), new DedicatedWorker(sta: true), a => { lock (ann ?? new()) ann?.Add(a); })
        { BusyPoll = TimeSpan.FromMilliseconds(20) };

    [Fact]
    public async Task F001_lecture_OM_ordre_effectif_sequences_lignes_de_texte()
    {
        var inv = new FakeInvoker(); var (app, _, _) = Om.Build();
        using var gw = Gateway(inv, app);
        var snap = await gw.ReadAsync();
        Assert.Equal("17925", snap.HostBuild);
        Assert.Equal(2, snap.Slides.Count);
        var s = snap.Slides[0];
        Assert.Equal(256, s.SlideId); Assert.False(s.Hidden); Assert.True(snap.Slides[1].Hidden);
        Assert.Equal(new[] { "Fondu", "Balayage" }, s.MainSequence.Select(e => e.DisplayName));
        Assert.Equal(new[] { 2, 3 }, s.MainSequence.Select(e => e.ShapeId));
        Assert.Single(s.InteractiveSequences);
        Assert.Equal(4, s.InteractiveSequences[0][0].TriggerShapeId);
        var lines = s.Shapes[0].Lines;
        Assert.Equal(new[] { 0, 1, 1 }, lines.Select(l => l.Paragraph));
        Assert.Equal(new[] { 0, 0, 6 }, lines.Select(l => l.Start));
        Assert.Equal(3844, s.Transition.EntryEffect);
        Assert.Equal("alt Photo", s.Shapes[1].AltText);
        Assert.Single(inv.Threads.Distinct()); // tous les appels sur le fil STA unique
    }

    [Fact]
    public async Task F161_diapositive_titre_et_contenu_du_theme_avec_puces_et_notes()
    {
        var inv = new FakeInvoker(); var (app, pres, _) = Om.Build(); object[]? args = null; F title = new(), body = new(), notes = new(); F Ph(F range) => new F().Set("TextFrame", new F().Set("TextRange", range));
        ((F)pres.P["Slides"]!).On("Add", a => { args = a; return new F().Set("SlideID", 778).Set("Shapes", new F().Set("HasTitle", -1).Set("Title", Ph(title)).On("Placeholders", _ => Ph(body))).Set("NotesPage", new F().Set("Shapes", new F().On("Placeholders", _ => Ph(notes)))); });
        using var gw = Gateway(inv, app); Assert.Equal(778, await gw.InsertContentSlideAsync(256, "Titre", new[] { "Un", "Deux" }, "À dire\nensuite")); Assert.Equal(new object[] { 2, 2 }, args); Assert.Equal(("Titre", "Un\rDeux", "À dire\rensuite"), ((string)title.P["Text"]!, (string)body.P["Text"]!, (string)notes.P["Text"]!));
    }

    [Fact]
    public async Task F059_diapositive_du_quiz_inseree_apres_la_courante_avec_son_titre()
    {
        var inv = new FakeInvoker(); var (app, pres, _) = Om.Build(); object[]? args = null; var title = new F();
        ((F)pres.P["Slides"]!).On("Add", a => { args = a; return new F().Set("SlideID", 777).Set("Shapes", new F().Set("HasTitle", -1).Set("Title", new F().Set("TextFrame", new F().Set("TextRange", title)))); });
        var ann = new List<HostWriteAnnouncement>(); using var gw = Gateway(inv, app, ann: ann);
        Assert.Equal(777, await gw.InsertSlideAfterAsync(256, "Mon quiz")); Assert.Equal(new object[] { 2, 11 }, args); Assert.Equal("Mon quiz", title.P["Text"]); Assert.Equal(WriteStatus.Written, ann.Single().Status);
        var (ro, _, _) = Om.Build(readOnly: true); using var gw2 = Gateway(new FakeInvoker(), ro); Assert.Null(await gw2.InsertSlideAfterAsync(256, "x"));
    }

    [Fact]
    public async Task Empreinte_legere_change_quand_une_forme_bouge()
    {
        var inv = new FakeInvoker(); var (app, pres, _) = Om.Build();
        using var gw = Gateway(inv, app);
        var a = (await gw.LightFingerprintsAsync(new long[] { 256 }))[0];
        Assert.Equal(a, (await gw.LightFingerprintsAsync(new long[] { 256 }))[0]);
        var shape = (F)((F)((F)((F)pres.P["Slides"]!).M["Item"](new object[] { 1 })!).P["Shapes"]!).M["Item"](new object[] { 2 })!;
        shape.P["Left"] = 999.0;
        Assert.NotEqual(a.Hash, (await gw.LightFingerprintsAsync(new long[] { 256 }))[0].Hash);
    }

    [Fact]
    public async Task F182_hote_occupe_lecture_mise_en_file_puis_executee()
    {
        var inv = new FakeInvoker(); var (app, _, _) = Om.Build();
        var busy = HostBusyReason.ModalDialog;
        var seen = new List<HostBusyReason>();
        using var gw = Gateway(inv, app, () => busy);
        gw.BusyChanged += b => seen.Add(b);
        var task = gw.ReadAsync();
        await Task.Delay(150);
        Assert.False(task.IsCompleted);
        Assert.DoesNotContain(inv.Calls, c => c.Contains("Slides")); // aucun appel envoyé pendant la boîte de dialogue
        busy = HostBusyReason.None;
        var snap = await task.WaitAsync(TimeSpan.FromSeconds(5));
        Assert.Equal(2, snap.Slides.Count);
        Assert.Equal(new[] { HostBusyReason.ModalDialog, HostBusyReason.None }, seen);
    }

    [Fact]
    public async Task Appel_rejete_par_l_hote_nouvel_essai()
    {
        var inv = new FakeInvoker { RejectNext = 3 }; var (app, _, _) = Om.Build();
        using var gw = Gateway(inv, app);
        var snap = await gw.ReadAsync(new long[] { 300 });
        Assert.Single(snap.Slides);
    }

    [Fact]
    public async Task Ecritures_regroupees_annoncees_et_refusees_en_lecture_seule()
    {
        var inv = new FakeInvoker(); var (app, pres, parts) = Om.Build();
        var ann = new List<HostWriteAnnouncement>();
        using var gw = Gateway(inv, app, ann: ann);
        Assert.Equal(WriteStatus.Written, (await gw.WriteCustomXmlPartAsync("<eapsilon:project xmlns:eapsilon=\"urn:loriot:project:1\" id=\"a\"/>")).Status);
        Assert.Equal(WriteStatus.Written, (await gw.WriteCustomXmlPartAsync("<eapsilon:project xmlns:eapsilon=\"urn:loriot:project:1\" id=\"b\"/>")).Status);
        Assert.Equal(1, Convert.ToInt32(parts.M["Count"](Array.Empty<object>())));   // la partie est remplacée, pas dupliquée
        Assert.Equal(WriteStatus.Written, (await gw.SetAltTextAsync(256, 3, "Photo : lavage des mains")).Status);
        Assert.Equal(WriteStatus.Written, (await gw.SetDecorativeAsync(256, 4, true)).Status);
        Assert.Equal(WriteStatus.Written, (await gw.SetNotesAsync(256, "notes")).Status);
        var undo = inv.Calls.Count(c => c == "call StartNewUndoEntry");
        Assert.Equal(5, undo); // une entrée d'annulation par écriture
        Assert.Equal(5, ann.Count);
        pres.P["ReadOnly"] = -1;
        var r = await gw.SetAltTextAsync(256, 3, "x");
        Assert.Equal(WriteStatus.Refused, r.Status); Assert.Equal("readOnly", r.Reason);
    }

    private static F Taggable(F s, string tag = "")
    { var t = new Dictionary<string, string> { [HostGatewayCore.VideoTag] = tag }; return s.Set("Tags", new F().On("Item", a => t.GetValueOrDefault((string)a[0], "")).On("Add", a => { t[(string)a[0]] = (string)a[1]; return null; })); }

    [Fact]
    public async Task F119_video_inseree_puis_remplacee_en_gardant_place_et_options()
    {
        var inv = new FakeInvoker(); var shapes = new List<F> { Taggable(Om.Shape(1, "Titre")) }; F? made = null; var coll = new F().On("Item", a => shapes[Convert.ToInt32(a[0]) - 1]); coll.M["Count"] = _ => shapes.Count;
        F Play() => new F().Set("PlaySettings", new F().Set("PlayOnEntry", 0).Set("HideWhileNotPlaying", 0).Set("LoopUntilStopped", 0).Set("RewindMovie", 0).Set("PauseAnimation", 0));
        coll.On("AddMediaObject2", a => { Assert.Equal(0, a[1]); made = Taggable(Om.Shape(50 + shapes.Count, "Média")).Set("Width", 1280.0).Set("Height", 720.0).Set("AnimationSettings", Play()).Set("MediaFormat", new F().Set("Muted", 0).Set("Volume", 0.5)); made.On("Delete", _ => { shapes.Remove(shapes.First(x => ReferenceEquals(x, made))); return null; }); var me = made; me.On("Delete", _ => { shapes.Remove(me); return null; }); shapes.Add(me); return me; });
        var slide = new F().Set("SlideID", 256L).Set("SlideIndex", 1).Set("Shapes", coll); var pres = new F().Set("ReadOnly", 0).Set("PageSetup", new F().Set("SlideWidth", 960.0).Set("SlideHeight", 540.0)).Set("Slides", new F().On("FindBySlideID", _ => slide)); var (app, real, _) = Om.Build(); foreach (var k in real.P.Keys.Except(pres.P.Keys).ToList()) pres.P[k] = real.P[k]; foreach (var k in app.P.Where(x => ReferenceEquals(x.Value, real)).Select(x => x.Key).ToList()) app.P[k] = pres; foreach (var k in app.P.Where(x => x.Value is F f && f.M.ContainsKey("Item")).Select(x => x.Key).ToList()) app.P[k] = F.Coll(new List<F> { pres });
        using var gw = Gateway(inv, app); Assert.Null(await gw.VideoTagAsync(256)); var r = await gw.InsertVideoAsync(256, "a.mp4", "Démonstration", "C:/v/montage.video.json"); Assert.True(r.Status == WriteStatus.Written, r.Reason); Assert.Equal(2, shapes.Count);
        var first = shapes[1]; Assert.Equal((768.0, 432.0, 96.0, 54.0), (Convert.ToDouble(first.P["Width"]), Convert.ToDouble(first.P["Height"]), Convert.ToDouble(first.P["Left"]), Convert.ToDouble(first.P["Top"]))); Assert.Equal("Démonstration", first.P["AlternativeText"]); Assert.Equal("C:/v/montage.video.json", await gw.VideoTagAsync(256));
        first.P["Left"] = 10.0; first.P["Top"] = 20.0; first.P["Width"] = 320.0; first.P["Height"] = 180.0; first.P["Name"] = "Ma vidéo"; ((F)((F)first.P["AnimationSettings"]!).P["PlaySettings"]!).P["PlayOnEntry"] = -1; ((F)first.P["MediaFormat"]!).P["Volume"] = 0.8;
        Assert.Equal(WriteStatus.Written, (await gw.InsertVideoAsync(256, "b.mp4", "autre", "C:/v/montage.video.json")).Status); var second = Assert.Single(shapes, x => !ReferenceEquals(x, shapes[0])); Assert.NotSame(first, second);
        Assert.Equal((320.0, 10.0, 20.0, "Ma vidéo"), (Convert.ToDouble(second.P["Width"]), Convert.ToDouble(second.P["Left"]), Convert.ToDouble(second.P["Top"]), second.P["Name"])); Assert.Equal(-1, ((F)((F)second.P["AnimationSettings"]!).P["PlaySettings"]!).P["PlayOnEntry"]); Assert.Equal(0.8, ((F)second.P["MediaFormat"]!).P["Volume"]); Assert.Equal("Démonstration", second.P["AlternativeText"]);
    }

    [Fact]
    public void F163_image_posee_dans_l_espace_libre()
    {
        var text = new FreeSpot.Box(60, 130, 330, 260); var z = FreeSpot.Find(960, 540, 1024, 576, new[] { new FreeSpot.Box(200, 30, 500, 60), text }); Assert.True(z.X >= text.X + text.W && z.Y >= 90 && z.X + z.W <= 960 && z.Y + z.H <= 540, z.ToString()); Assert.Equal(1024 / 576.0, z.W / z.H, 3);
        Assert.Equal(new FreeSpot.Box(192, 108, 576, 324), FreeSpot.Find(960, 540, 1024, 576, new[] { new FreeSpot.Box(0, 0, 960, 540) })); Assert.Equal(192, FreeSpot.Find(960, 540, 1024, 576, new[] { new FreeSpot.Box(100, 60, 800, 420) }).X);
    }
    [Fact]
    public async Task F163_image_inseree_centree_avec_description()
    {
        var inv = new FakeInvoker(); F? made = null; var coll = new F().On("AddPicture", a => { Assert.Equal(new object[] { "a.png", 0, -1 }, a.Take(3)); return made = Om.Shape(9, "Image").Set("Width", 1024.0).Set("Height", 576.0).Set("Id", 9); });
        var slide = new F().Set("SlideID", 256L).Set("SlideIndex", 1).Set("Shapes", coll); var pres = new F().Set("ReadOnly", 0).Set("PageSetup", new F().Set("SlideWidth", 960.0).Set("SlideHeight", 540.0)).Set("Slides", new F().On("FindBySlideID", _ => slide)); var (app, real, _) = Om.Build(); foreach (var k in real.P.Keys.Except(pres.P.Keys).ToList()) pres.P[k] = real.P[k]; foreach (var k in app.P.Where(x => ReferenceEquals(x.Value, real)).Select(x => x.Key).ToList()) app.P[k] = pres; foreach (var k in app.P.Where(x => x.Value is F f && f.M.ContainsKey("Item")).Select(x => x.Key).ToList()) app.P[k] = F.Coll(new List<F> { pres });
        using var gw = Gateway(inv, app); var (r, id) = await gw.InsertPictureAsync(256, "a.png", "Un jardin"); Assert.True(r.Status == WriteStatus.Written, r.Reason); Assert.Equal(9, id); Assert.Equal("Un jardin", made!.P["AlternativeText"]); Assert.Equal((576.0, 324.0, 192.0, 108.0), (Convert.ToDouble(made.P["Width"]), Convert.ToDouble(made.P["Height"]), Convert.ToDouble(made.P["Left"]), Convert.ToDouble(made.P["Top"])));
        pres.P["ReadOnly"] = -1; Assert.Equal(WriteStatus.Refused, (await gw.InsertPictureAsync(256, "a.png", "x")).Result.Status);
    }

    [Fact]
    public async Task Ecriture_pendant_un_diaporama_mise_en_file_puis_annoncee()
    {
        var inv = new FakeInvoker(); var (app, _, _) = Om.Build();
        var busy = HostBusyReason.SlideShow;
        var ann = new List<HostWriteAnnouncement>();
        using var gw = Gateway(inv, app, () => busy, ann);
        var r = await gw.SetAltTextAsync(256, 3, "plus tard");
        Assert.Equal(WriteStatus.Queued, r.Status);
        Assert.Equal(1, gw.QueuedWrites);
        busy = HostBusyReason.None;
        for (var i = 0; i < 100 && gw.QueuedWrites > 0; i++) await Task.Delay(20);
        await Task.Delay(50);
        lock (ann) Assert.Contains(ann, a => a.Status == WriteStatus.Written && a.Kind == "altText");
    }

    [Fact]
    public async Task Exports_et_commandes()
    {
        var inv = new FakeInvoker(); var (app, _, _) = Om.Build();
        using var gw = Gateway(inv, app);
        Assert.Equal(WriteStatus.Written, (await gw.ExportSlideAsync(256, "/tmp/x.png", 320)).Status);
        Assert.Equal(WriteStatus.Refused, (await gw.ExportShapeAsync(256, 99, "/tmp/y.png", false)).Status);
        Assert.Equal(WriteStatus.Written, (await gw.SelectShapeAsync(256, 3)).Status);
        Assert.Equal(WriteStatus.Written, (await gw.SaveCopyAsAsync("/tmp/copie.pptx")).Status);
        Assert.Contains("call GotoSlide", inv.Calls);
    }

    [Fact]
    public async Task F033_video_de_repli_sur_une_copie_reduite_a_une_diapositive_jamais_sur_l_original()
    {
        var inv = new FakeInvoker(); var (app, pres, _) = Om.Build();
        var (_, temp, _) = Om.Build();
        var closed = false; object[]? video = null;
        var slides = (F)temp.P["Slides"]!;
        var remaining = 2;
        for (var i = 1; i <= 2; i++)
        {
            var s = (F)slides.M["Item"](new object[] { i })!;
            s.On("Delete", _ => { remaining--; return null; });
            s.Set("Background", new F().Set("Fill", new F().On("Solid", _ => null).Set("ForeColor", new F())));
        }
        temp.On("CreateVideo", a => { video = a; return null; }).On("Close", _ => { closed = true; return null; });
        var presentations = (F)app.P["Presentations"]!;
        presentations.On("Open", a => { Assert.Equal(0, a[3]); return temp; });
        using var gw = new HostGatewayCore(inv, () => app, () => @"C:\cours\Hygiène.pptx", () => HostBusyReason.None, new DedicatedWorker(true)) { VideoPoll = TimeSpan.FromMilliseconds(10) };
        var r = await gw.CreateVideoAsync(new VideoRequest("/tmp/copie.pptx", "/tmp/v.mp4", 256, IsolateShapeId: 3, BackgroundRgb: 0xFFFFFF));
        Assert.Equal(WriteStatus.Written, r.Status);
        Assert.Equal(1, remaining); Assert.True(closed); Assert.Equal("/tmp/v.mp4", video![0]);
        var sh = (F)((F)slides.M["Item"](new object[] { 1 })!).P["Shapes"]!;
        Assert.Equal(new object?[] { 0, -1, 0 }, Enumerable.Range(1, 3).Select(k => ((F)sh.M["Item"](new object[] { k })!).P["Visible"]));
        Assert.False(pres.M.ContainsKey("Close"));
        Assert.Equal("authorPresentation", (await gw.CreateVideoAsync(new VideoRequest(@"C:\cours\Hygiène.pptx", "/tmp/v.mp4", 256))).Reason);
    }
}
