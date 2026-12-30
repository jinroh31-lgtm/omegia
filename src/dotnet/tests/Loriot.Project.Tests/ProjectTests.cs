using System.IO.Compression;
using System.Text.Json.Nodes;
using Loriot.Project;
using Xunit;

namespace Loriot.Project.Tests;

public sealed class Tmp : IDisposable
{
    public string Dir { get; } = Path.Combine(Path.GetTempPath(), "loriot-tests", Guid.NewGuid().ToString("N"));
    public Tmp() { Directory.CreateDirectory(Dir); }
    public string P(params string[] parts) => Path.Combine(new[] { Dir }.Concat(parts).ToArray());
    public void Dispose() { AtomicFile.Fault = null; try { Directory.Delete(Dir, true); } catch (IOException) { } }

    /// <summary>.pptx minimal (zip) portant éventuellement la partie XML personnalisée du projet.</summary>
    public string Pptx(string path, string? projectId)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        using var z = ZipFile.Open(path, ZipArchiveMode.Create);
        using (var w = new StreamWriter(z.CreateEntry("ppt/presentation.xml").Open())) w.Write("<p:presentation xmlns:p=\"x\"/>");
        if (projectId != null)
            using (var w = new StreamWriter(z.CreateEntry("customXml/item1.xml").Open())) w.Write(CustomXmlLink.BuildPart(projectId, "x.loriot"));
        return path;
    }
}

public sealed class FakeProbe : IFileAttributesProbe
{
    public Dictionary<string, FileAttributes> Map { get; } = new(StringComparer.Ordinal);
    public FileAttributes? Get(string path) => Map.TryGetValue(Path.GetFullPath(path), out var a) ? a : FileAttributes.Normal;
}

public sealed class Clock { public DateTimeOffset Now = new(2026, 12, 21, 10, 0, 0, TimeSpan.Zero); }

public class ProjectTests
{
    private static ProjectStore Store(Tmp t, Clock c, IFileAttributesProbe? probe = null) => new(t.P("local"), probe ?? new FakeProbe(), () => c.Now);

    [Fact]
    public void F211_1_deux_enregistrements_sans_modification_identiques_octet_pour_octet()
    {
        using var t = new Tmp(); var c = new Clock();
        var pres = t.Pptx(t.P("cours", "Hygiène des mains.pptx"), null);
        using var s = Store(t, c).Create(pres, "Hygiène des mains");
        s.Document.SyncSlideOrder(new long[] { 256, 257, 258 });
        s.Document.Slide("s257")["titleOverride"] = "Les 5 moments";
        s.Save();
        var a = File.ReadAllBytes(s.ProjectFile);
        Assert.False(s.Save());
        // Relecture + réécriture complète : mêmes octets.
        var reparsed = ProjectDocument.Parse(a);
        Assert.Equal(a, reparsed.ToBytes());
        Assert.DoesNotContain((byte)'\r', a);
        Assert.False(a.Length >= 3 && a[0] == 0xEF && a[1] == 0xBB);
        var text = System.Text.Encoding.UTF8.GetString(a);
        Assert.True(text.IndexOf("\"format\"", StringComparison.Ordinal) < text.IndexOf("\"projectId\"", StringComparison.Ordinal));
        Assert.True(text.IndexOf("\"s256\"", StringComparison.Ordinal) < text.IndexOf("\"s257\"", StringComparison.Ordinal));
    }

    [Fact]
    public void F211_champs_inconnus_conserves_et_version_majeure_superieure_en_lecture_seule()
    {
        using var t = new Tmp(); var c = new Clock();
        var pres = t.Pptx(t.P("a.pptx"), null);
        var store = Store(t, c);
        string id;
        using (var s = store.Create(pres, "A"))
        {
            s.Document.Root["futur"] = new JsonObject { ["x"] = 1 };
            s.Save(); id = s.Document.ProjectId;
        }
        using (var s = store.Open(pres, id).Session!)
            Assert.Equal(1, (int)s.Document.Root["futur"]!["x"]!);
        var file = Path.Combine(ProjectStore.DataDirFor(pres), "project.json");
        var o = JsonNode.Parse(File.ReadAllText(file))!.AsObject(); o["schemaVersion"] = "2.0.0";
        File.WriteAllText(file, o.ToJsonString());
        var r = store.Open(pres, id);
        Assert.True(r.Session!.ReadOnly);
        Assert.Contains(r.Warnings, w => w.Kind == WarningKind.NewerVersionReadOnly);
        Assert.Throws<InvalidOperationException>(() => r.Session.Save());
        r.Session.Dispose();
    }

    [Theory]
    [InlineData("write-begin")]
    [InlineData("write-half")]
    [InlineData("before-replace")]
    public void F204_1_panne_a_chaque_etape_d_ecriture_aucun_fichier_corrompu(string step)
    {
        using var t = new Tmp(); var c = new Clock();
        var pres = t.Pptx(t.P("b.pptx"), null);
        using var s = Store(t, c).Create(pres, "B");
        s.Save();
        var before = File.ReadAllBytes(s.ProjectFile);
        s.Document.Course["title"] = "Nouveau titre";
        AtomicFile.Fault = x => { if (x == step) throw new IOException("panne simulée " + x); };
        Assert.Throws<IOException>(() => s.Save());
        AtomicFile.Fault = null;
        Assert.Equal(before, File.ReadAllBytes(s.ProjectFile));           // ancien contenu intact
        Assert.Empty(Directory.EnumerateFiles(s.DataDir, "*" + AtomicFile.TempSuffix));
        Assert.True(s.Save());
        Assert.Equal("Nouveau titre", (string?)ProjectDocument.Parse(File.ReadAllBytes(s.ProjectFile)).Course["title"]);
    }

    [Fact]
    public void F204_1_ecritures_concurrentes_et_dematerialisation_produisent_des_avertissements()
    {
        using var t = new Tmp(); var c = new Clock(); var probe = new FakeProbe();
        var pres = t.Pptx(t.P("sync", "c.pptx"), null);
        var store = Store(t, c, probe);
        string id; string dataDir;
        using (var s = store.Create(pres, "C")) { id = s.Document.ProjectId; dataDir = s.DataDir; }
        // Copie de conflit créée par le service + fichier « en ligne seulement » + temporaire orphelin.
        File.Copy(Path.Combine(dataDir, "project.json"), Path.Combine(dataDir, "project-PORTABLE-MATHI.json"));
        File.WriteAllText(Path.Combine(dataDir, ".project.json.ABCD" + AtomicFile.TempSuffix), "{");
        probe.Map[Path.GetFullPath(Path.Combine(dataDir, "project.json"))] = (FileAttributes)SyncAwareness.RecallOnDataAccess;
        var r = store.Open(pres, id);
        Assert.Equal(OpenSituation.Ready, r.Situation);
        Assert.Contains(r.Warnings, w => w.Kind == WarningKind.ConflictCopy);
        Assert.Contains(r.Warnings, w => w.Kind == WarningKind.CloudOnly);
        Assert.Contains(r.Warnings, w => w.Kind == WarningKind.OrphanTemp);
        // Deuxième ouverture pendant que la première tient le verrou : refus signalé.
        var r2 = store.Open(pres, id);
        Assert.Equal(OpenSituation.Locked, r2.Situation);
        Assert.NotNull(r2.Holder);
        // Écritures en rafale entrecoupées de modifications « distantes » : le fichier reste toujours lisible.
        for (var i = 0; i < 50; i++)
        {
            r.Session!.Document.Course["title"] = "T" + i;
            r.Session.Save();
            ProjectDocument.Parse(File.ReadAllBytes(r.Session.ProjectFile));
        }
        r.Session!.Dispose();
    }

    [Fact]
    public void Verrou_perime_repris()
    {
        using var t = new Tmp(); var c = new Clock();
        var dir = t.P("p.loriot"); Directory.CreateDirectory(dir);
        File.WriteAllText(ProjectLock.PathFor(dir), "{\"pid\":1,\"machine\":\"AUTRE-PC\",\"at\":\"2026-12-21T09:00:00+00:00\"}");
        Assert.Null(ProjectLock.TryAcquire(dir, () => c.Now.AddMinutes(-55), out var h));
        Assert.Equal("AUTRE-PC", h!.Machine);
        using var l = ProjectLock.TryAcquire(dir, () => c.Now, out _);
        Assert.NotNull(l);
    }

    [Fact]
    public void F212_1_autosauvegarde_puis_arret_force_la_version_restauree_contient_la_modification()
    {
        using var t = new Tmp(); var c = new Clock();
        var pres = t.Pptx(t.P("d.pptx"), null);
        var store = Store(t, c);
        var s = store.Create(pres, "D");
        var id = s.Document.ProjectId;
        // L'auteur modifie (quiz en L3 ; ici réglage de diapositive), autosauvegarde à 2 min, arrêt forcé à 3 min.
        s.Document.Slide("s300")["titleOverride"] = "Quiz modifié";
        c.Now = c.Now.AddMinutes(2);
        Assert.True(s.AutosaveTick());
        c.Now = c.Now.AddMinutes(1);
        // Arrêt forcé : ni Dispose ni nettoyage ; le verrou de ce processus reste, comme après un plantage.
        File.Delete(ProjectLock.PathFor(s.DataDir)); // le processus « mort » ne compte plus (même machine)
        var r = store.Open(pres, id);
        Assert.Equal(OpenSituation.Ready, r.Situation);
        Assert.Contains(r.Warnings, w => w.Kind == WarningKind.UncleanShutdown);
        Assert.Equal("Quiz modifié", (string?)r.Session!.Document.Slide("s300")["titleOverride"]);
        var versions = r.Session.History.List();
        Assert.True(versions.Count >= 2);
        Assert.Equal("Quiz modifié", (string?)r.Session.History.TryLoad(versions[0].File)!.Slide("s300")["titleOverride"]);
        Assert.Contains("s300", versions[0].Summary);
        r.Session.Dispose();
    }

    [Fact]
    public void F195_1_fichier_corrompu_par_un_arret_restauration_de_la_derniere_version_coherente()
    {
        using var t = new Tmp(); var c = new Clock();
        var pres = t.Pptx(t.P("e.pptx"), null);
        var store = Store(t, c);
        string id, dataDir;
        using (var s = store.Create(pres, "E"))
        {
            id = s.Document.ProjectId; dataDir = s.DataDir;
            s.Document.Course["title"] = "Version cohérente";
            c.Now = c.Now.AddMinutes(1);
            s.AutosaveTick();
        }
        File.WriteAllText(Path.Combine(dataDir, "project.json"), "{\"format\":\"loriot.proj"); // fichier tronqué
        var r = store.Open(pres, id);
        Assert.Equal(OpenSituation.Ready, r.Situation);
        Assert.Contains(r.Warnings, w => w.Kind == WarningKind.CorruptRestored);
        Assert.Equal("Version cohérente", (string?)r.Session!.Document.Course["title"]);
        Assert.Single(Directory.EnumerateFiles(dataDir, "project.corrompu-*.json"));
        r.Session.Dispose();
    }

    [Fact]
    public void F212_restauration_en_copie_ou_en_remplacement_et_media_absent_signale()
    {
        using var t = new Tmp(); var c = new Clock();
        var pres = t.Pptx(t.P("f.pptx"), null);
        using var s = Store(t, c).Create(pres, "F");
        Directory.CreateDirectory(Path.Combine(s.DataDir, "media"));
        File.WriteAllText(Path.Combine(s.DataDir, "media", "son-couloir.mp3"), "x");
        s.Document.Course["title"] = "Avant";
        c.Now = c.Now.AddMinutes(1); s.AutosaveTick();
        var v = s.History.List()[0].File;
        File.Delete(Path.Combine(s.DataDir, "media", "son-couloir.mp3"));
        s.Document.Course["title"] = "Après";
        c.Now = c.Now.AddMinutes(1); s.AutosaveTick();
        Assert.Equal(new[] { "son-couloir.mp3" }, s.History.MissingMedia(v, s.DataDir));
        var copy = s.Restore(v, inCopy: true);
        Assert.Equal("Avant", (string?)ProjectDocument.Parse(File.ReadAllBytes(Path.Combine(copy, "project.json"))).Course["title"]);
        Assert.Equal("Après", (string?)s.Document.Course["title"]);
        s.Restore(v, inCopy: false);
        Assert.Equal("Avant", (string?)s.Document.Course["title"]);
    }

    [Fact]
    public void F183_1_presentation_renommee_et_deplacee_sans_ses_donnees_reassociation_narration_intacte()
    {
        using var t = new Tmp(); var c = new Clock();
        var store = Store(t, c);
        var pres = t.Pptx(t.P("A", "Cours.pptx"), null);
        string id, dataDir;
        using (var s = store.Create(pres, "Cours"))
        {
            id = s.Document.ProjectId; dataDir = s.DataDir;
            Directory.CreateDirectory(Path.Combine(dataDir, "media"));
            File.WriteAllBytes(Path.Combine(dataDir, "media", "s257-narration-01.m4a"), new byte[] { 1, 2, 3, 4 });
            s.Document.Root["narration"] = new JsonArray { new JsonObject { ["slide"] = "s257", ["clips"] = new JsonArray { new JsonObject { ["media"] = "s257-narration-01.m4a" } } } };
            s.Save();
        }
        // L'hôte a écrit la partie XML personnalisée ; l'auteur renomme et déplace la présentation seule.
        File.Delete(pres);
        var moved = t.Pptx(t.P("B", "Cours renommé.pptx"), id);
        Assert.Equal(id, CustomXmlLink.ReadProjectId(moved, new FakeProbe()));
        var r = store.Open(moved, id);
        Assert.Equal(OpenSituation.DataElsewhere, r.Situation);
        Assert.Equal(dataDir, r.FoundDataDir);
        using var s2 = store.Reassociate(moved, r.FoundDataDir!, copy: false);
        Assert.Equal(new byte[] { 1, 2, 3, 4 }, File.ReadAllBytes(Path.Combine(s2.DataDir, "media", "s257-narration-01.m4a")));
        Assert.Equal("s257-narration-01.m4a", (string?)s2.Document.Root["narration"]![0]!["clips"]![0]!["media"]);
        Assert.Equal("Cours renommé.pptx", (string?)s2.Document.Presentation["relativePath"]);
    }

    [Fact]
    public void F183_presentation_copiee_duplication_et_donnees_supprimees()
    {
        using var t = new Tmp(); var c = new Clock();
        var store = Store(t, c);
        var pres = t.Pptx(t.P("g.pptx"), null);
        string id;
        using (var s = store.Create(pres, "G")) id = s.Document.ProjectId;
        Assert.Equal(OpenSituation.CopiedPresentation, store.Open(pres, Guid.NewGuid().ToString()).Situation);
        // « Enregistrer sous » à côté de l'original : jamais proposer de déplacer les données de l'original
        var twin = t.Pptx(t.P("g2.pptx"), id); var tw = store.Open(twin, id); Assert.Equal(OpenSituation.CopiedPresentation, tw.Situation); string twinId; using (var d2 = store.Duplicate(twin, tw.FoundDataDir!)) { Assert.NotEqual(id, d2.Document.ProjectId); twinId = d2.Document.ProjectId; }
        var back = store.Open(twin, id); using (back.Session) { Assert.Equal((OpenSituation.Ready, true, twinId), (back.Situation, back.StaleLink, back.Session!.Document.ProjectId)); }   // dupliquée, puis fermée sans enregistrer dans PowerPoint
        Assert.Equal(OpenSituation.CopiedPresentation, store.Open(twin, Guid.NewGuid().ToString("D")).Situation); Assert.True(Directory.Exists(t.P("g.loriot")));
        var other = t.Pptx(t.P("autre", "h.pptx"), Guid.NewGuid().ToString());
        Assert.Equal(OpenSituation.DataMissing, store.Open(other, CustomXmlLink.ReadProjectId(other, new FakeProbe())).Situation);
        Assert.Equal(OpenSituation.NoProject, store.Open(t.Pptx(t.P("i.pptx"), null), null).Situation);
        using var dup = store.Duplicate(t.Pptx(t.P("copie", "g.pptx"), id), ProjectStore.DataDirFor(pres));
        Assert.NotEqual(id, dup.Document.ProjectId);
    }

    [Fact]
    public void T9_fichier_dematerialise_jamais_ouvert_pour_la_recherche()
    {
        using var t = new Tmp();
        var probe = new FakeProbe();
        var id = Guid.NewGuid().ToString();
        var local = t.Pptx(t.P("x", "local.pptx"), id);
        var cloud = t.Pptx(t.P("x", "cloud.pptx"), id);
        probe.Map[Path.GetFullPath(cloud)] = (FileAttributes)SyncAwareness.RecallOnOpen;
        var found = CustomXmlLink.FindPresentations(new[] { t.P("x") }, id, probe);
        Assert.Equal(new[] { local }, found);
    }

    [Fact]
    public void F184_1_export_puis_import_fichiers_identiques()
    {
        using var t = new Tmp(); var c = new Clock();
        var pres = t.Pptx(t.P("src", "Module.pptx"), null);
        string dataDir;
        using (var s = Store(t, c).Create(pres, "Module"))
        {
            dataDir = s.DataDir;
            Directory.CreateDirectory(Path.Combine(dataDir, "media"));
            File.WriteAllText(Path.Combine(dataDir, "media", "a.m4a"), "audio");
            s.Document.Slide("s1")["hidden"] = true; s.Save();
        }
        var zip = t.P("Module.omegia.zip");
        ProjectArchive.Export(pres, dataDir, zip);
        Assert.Empty(ProjectArchive.Verify(zip));
        var imported = ProjectArchive.Import(zip, t.P("autre-poste"), replaceExisting: false);
        Assert.Equal(File.ReadAllBytes(pres), File.ReadAllBytes(imported));
        foreach (var f in Directory.EnumerateFiles(dataDir, "*", SearchOption.AllDirectories).Where(f => !f.Contains("history") && !f.EndsWith(".lock")))
            Assert.Equal(File.ReadAllBytes(f), File.ReadAllBytes(Path.Combine(ProjectStore.DataDirFor(imported), Path.GetRelativePath(dataDir, f))));
        // Deux exports successifs identiques (archive comparable).
        var zip2 = t.P("Module2.zip"); ProjectArchive.Export(pres, dataDir, zip2);
        Assert.Equal(File.ReadAllBytes(zip), File.ReadAllBytes(zip2));
        // Import sur un projet existant sans remplacement : copie.
        var again = ProjectArchive.Import(zip, t.P("autre-poste"), replaceExisting: false);
        Assert.Contains("(importé)", again);
    }

    [Theory]
    [InlineData("../evil.txt")]
    [InlineData("/etc/passwd")]
    [InlineData("C:/Windows/x.dll")]
    [InlineData("project\\..\\..\\x")]
    [InlineData("project/./x")]
    public void F184_chemins_malveillants_refuses(string name)
    {
        Assert.False(ProjectArchive.IsSafe(name));
        using var t = new Tmp();
        var zip = t.P("evil.zip");
        using (var z = ZipFile.Open(zip, ZipArchiveMode.Create))
        {
            using (var w = new StreamWriter(z.CreateEntry(name).Open())) w.Write("x");
            using (var w = new StreamWriter(z.CreateEntry(ProjectArchive.ManifestName).Open())) w.Write("{\"entries\":[]}");
        }
        Assert.Contains(ProjectArchive.Verify(zip), p => p.Reason == "chemin refusé");
        Assert.Throws<InvalidDataException>(() => ProjectArchive.Import(zip, t.P("dest"), false));
        Assert.False(Directory.Exists(t.P("dest")) && Directory.EnumerateFileSystemEntries(t.P("dest")).Any());
    }

    [Fact]
    public void F184_archive_corrompue_refusee_avec_diagnostic()
    {
        using var t = new Tmp(); var c = new Clock();
        var pres = t.Pptx(t.P("m.pptx"), null);
        string dataDir;
        using (var s = Store(t, c).Create(pres, "M")) dataDir = s.DataDir;
        var zip = t.P("m.zip");
        ProjectArchive.Export(pres, dataDir, zip);
        using (var z = ZipFile.Open(zip, ZipArchiveMode.Update))
        {
            z.GetEntry("project/project.json")!.Delete();
            using var w = new StreamWriter(z.CreateEntry("project/project.json").Open()); w.Write("{}");
        }
        Assert.Contains(ProjectArchive.Verify(zip), p => p.Reason == "empreinte différente");
        File.WriteAllText(t.P("pas-un-zip.zip"), "bonjour");
        Assert.Contains(ProjectArchive.Verify(t.P("pas-un-zip.zip")), p => p.Reason.StartsWith("archive illisible"));
    }

    [Fact]
    public void Suivi_de_la_presentation_diapositive_supprimee_conservee_a_part()
    {
        var d = ProjectDocument.New("id", "a.pptx", "A");
        d.SyncSlideOrder(new long[] { 1, 2, 3 });
        d.Slide("s2")["locked"] = true;
        d.SyncSlideOrder(new long[] { 3, 1 });
        Assert.Equal(new[] { "s3", "s1" }, d.Slides.Select(k => k.Key));
        Assert.True((bool)d.Root["ext"]!["orphanSlides"]!["s2"]!["locked"]!);
    }

    [Fact]
    public void Fichier_tenu_par_un_autre_programme_un_instant()
    {
        var n = 0; Assert.Equal(7, SafeFile.Retry(() => ++n < 4 ? throw new UnauthorizedAccessException() : 7)); Assert.Equal(4, n);
        n = 0; Assert.Throws<UnauthorizedAccessException>(() => SafeFile.Retry(() => { n++; throw new UnauthorizedAccessException(); }, 120)); Assert.True(n > 1);
        n = 0; Assert.Throws<FileNotFoundException>(() => SafeFile.Retry(() => { n++; throw new FileNotFoundException(); })); Assert.Equal(1, n);
        n = 0; Assert.Throws<IOException>(() => SafeFile.Retry(() => { n++; throw new IOException("disque plein", unchecked((int)0x80070070)); })); Assert.Equal(1, n);
        n = 0; SafeFile.Retry(() => { if (++n < 3) throw new IOException("pris", unchecked((int)0x80070020)); }); Assert.Equal(3, n);
        var d = Directory.CreateTempSubdirectory().FullName; var a = Path.Combine(d, "a.tmp"); var b = Path.Combine(d, "b.mp4"); File.WriteAllText(a, "x"); File.WriteAllText(b, "ancien"); SafeFile.Move(a, b); Assert.Equal("x", File.ReadAllText(b)); Assert.False(File.Exists(a)); Directory.Delete(d, true);
    }
}
