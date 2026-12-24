using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loriot.Project;
using Loriot.Publish.Scorm;

namespace Loriot.Publish.Module;

public sealed class PublishOptions
{
    /// <summary>Dossier du module (HTML5) ; pour un paquet SCORM, dossier de travail puis ZIP à côté.</summary>
    public required string OutputDir { get; init; }
    /// <summary>Runtime construit par `build-player.mjs` (boot, lrt js/css, runtime-manifest.json).</summary>
    public required string RuntimeDir { get; init; }
    public LmsTarget Lms { get; init; } = LmsTarget.None;
    public IReadOnlyCollection<string>? SlideSelection { get; init; }
    public string? Title { get; init; }
    public string Description { get; init; } = "";
    public IReadOnlyList<string> Keywords { get; init; } = Array.Empty<string>();
    public string? Identifier { get; init; }
    public string? PresentationDir { get; init; }
    /// <summary>Dossier de données du projet (`contents/`, `media/`) : quiz attachés.</summary>
    public string? ContentDir { get; init; }
    /// <summary>Autres langues du même module (F-156) ; la version principale est celle passée à `Publish`.</summary>
    public IReadOnlyList<CourseVersion> Versions { get; init; } = Array.Empty<CourseVersion>();
    /// <summary>Projet dont le filigrane sert pour toutes les langues ; par défaut, celui de chaque version.</summary>
    internal (ProjectDocument Project, string? ContentDir)? Mark { get; set; }
    /// <summary>Applique mot de passe, dates et domaines du projet (F-144) : publication seulement, jamais l'aperçu ni la vidéo.</summary>
    public bool Protect { get; init; }
    public bool ConfirmNonEmpty { get; init; }
    /// <summary>Version à relire (F-214) : le lecteur offre un panneau de remarques.</summary>
    public bool Review { get; init; }
    /// <summary>Allège une image (F-143) : nom, octets → octets plus légers dans le même format, ou null pour garder l'original.</summary>
    public Func<string, byte[], byte[]?>? Shrink { get; init; }
    public bool IndexNotes { get; init; }
    public string ToolVersion { get; init; } = "0.1.0";
    public IReadOnlyList<string> RuntimeLicences { get; init; } = Array.Empty<string>();
}

/// <summary>Une version du cours dans une langue : modèle converti, projet, actifs, dossiers.</summary>
public sealed record CourseVersion(JsonObject Model, ProjectDocument Project, ISceneProvider Scene, string? ContentDir, string? PresentationDir, string? Title = null);
internal sealed record Assembled(string Lang, string Title, ProjectDocument Project, SortedDictionary<string, byte[]> Files, bool Graded, string Structure, bool Online = false);

public sealed record PublishResult(string ModuleDir, string? ZipPath, int Written, int Unchanged, int Removed, long Bytes, TimeSpan Duration, IReadOnlyList<string> Notes)
{
    /// <summary>Octets gagnés sur les images par le réglage de qualité.</summary>
    public long Saved { get; init; }
}

public sealed class PublishRefusedException(string code, string detail) : Exception(code + " : " + detail)
{
    public string Code { get; } = code;
    public string Detail { get; } = detail;
}

/// <summary>
/// Assemblage du module publié (architecture §4) : arborescence, lanceur modifiable sans script ni style en ligne,
/// CSP, données `LRT.put`, fichiers liés, inventaire, paquets SCORM. Publication incrémentale : un fichier inchangé
/// n'est pas réécrit ; seuls les fichiers de l'inventaire précédent sont supprimés (jamais hors du module).
/// </summary>
public sealed class ModulePublisher
{
    public const string ManifestName = "LORIOT-MANIFEST.json";
    public const string AuthorStart = "<!-- omegia:ajouts-auteur:debut -->";
    public const string AuthorEnd = "<!-- omegia:ajouts-auteur:fin -->";
    public const int MaxWindowsPath = 259;

    private readonly ISceneProvider _scene;
    public ModulePublisher(ISceneProvider scene) { _scene = scene; }

    public PublishResult Publish(JsonObject model, ProjectDocument project, PublishOptions o, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        var notes = new List<string>();
        var files = new SortedDictionary<string, byte[]>(StringComparer.Ordinal);
        // ---- runtime
        var rt = JsonNode.Parse(File.ReadAllText(Path.Combine(o.RuntimeDir, "runtime-manifest.json")))!.AsObject();
        string R(string k) => "lrt/" + (string)rt[k]!;
        foreach (var k in new[] { "boot", "lrt", "css" }) files[R(k)] = File.ReadAllBytes(Path.Combine(o.RuntimeDir, (string)rt[k]!));
        files["lrt/LICENCES.txt"] = Encoding.UTF8.GetBytes(Licences(o.RuntimeLicences));

        var caps = new SortedSet<string>(StringComparer.Ordinal);
        var multi = o.Versions.Count > 0; o.Mark = (project, o.ContentDir);
        var main = Assemble(new CourseVersion(model, project, _scene, o.ContentDir, o.PresentationDir, o.Title), o, multi ? new(StringComparer.Ordinal) : files, caps, notes, o.SlideSelection, ct);
        var all = new List<Assembled> { main };
        if (multi)
        {
            foreach (var v in o.Versions) all.Add(Assemble(v, o, new(StringComparer.Ordinal), caps, notes, null, ct));
            if (all.GroupBy(x => x.Lang, StringComparer.OrdinalIgnoreCase).FirstOrDefault(g => g.Count() > 1) is { } twice) throw new PublishRefusedException("sameLanguage", twice.Key);
            LanguagePack.Merge(files, all, project, o.Lms);
        }
        var (title, lang) = (main.Title, main.Lang);
        long saved = 0;
        if (o.Shrink != null) foreach (var (name, bytes) in files.Where(f => f.Value.Length > 40_000 && Path.GetExtension(f.Key).ToLowerInvariant() is ".jpg" or ".jpeg" or ".png").ToList())
        {
            ct.ThrowIfCancellationRequested(); if (o.Shrink(name, bytes) is { Length: > 0 } lighter && lighter.Length < bytes.Length * 0.9) { saved += bytes.Length - lighter.Length; files[name] = lighter; }
        }
        var locked = o.Protect && Protection.Apply(files, project, lang);

        // ---- lanceur (zone de l'auteur préservée à la republication)
        var author = ReadAuthorZone(Path.Combine(o.OutputDir, "index.html"));
        files["index.html"] = Encoding.UTF8.GetBytes(IndexHtml(locked && Protection.HasPassword(project) ? lang.StartsWith("fr", StringComparison.OrdinalIgnoreCase) ? "Module protégé" : "Protected module" : title, lang, R("boot"), R("lrt"), R("css"), caps, author, ActivityPackage.Is(o.Lms) || o.Lms == LmsTarget.Aicc, multi, locked, all.Any(a => WebContent.HasRemote(a.Project) || a.Online)));

        // ---- SCORM
        string? zip = null;
        if (o.Lms != LmsTarget.None)
        {
            var meta = new ScormMetadata(o.Identifier ?? ("OMEG-" + project.ProjectId), title, title, o.Description, o.Keywords, lang);
            if (ActivityPackage.Is(o.Lms))
            {
                var graded = all.All(x => x.Graded);   // « réussi » n'est exigé que si toutes les langues comportent une évaluation
                var (name, doc) = ActivityPackage.Build(o.Lms, meta, ActivityPackage.ActivityId(project.ProjectId), graded); files[name] = Xml(doc);
            }
            else if (o.Lms == LmsTarget.Aicc) foreach (var (name, bytes) in AiccPackage.Files(meta, "Omegia")) files[name] = bytes;
            else
            {
            ScormManifest.SanitizeId(meta.Identifier, out var changed);
            if (changed) notes.Add("identifiantCorrige");
            string? lomFile = null;
            if (ScormManifest.Is2004(o.Lms)) { lomFile = "omegia-metadata.xml"; files[lomFile] = Xml(ScormManifest.Lom(meta)); }
            foreach (var (name, bytes) in ScormManifest.SchemaFiles(o.Lms)) files[name] = bytes;
            files["imsmanifest.xml"] = Xml(ScormManifest.Build(o.Lms, meta, files.Keys.ToList(), "index.html", lomFile));
            }
            if (files.Values.Sum(b => (long)b.Length) > 200L * 1024 * 1024) notes.Add("paquetVolumineux");
        }

        // ---- inventaire + contrôle des chemins
        var inventory = new JsonArray();
        foreach (var (p, b) in files)
            inventory.Add(new JsonObject { ["path"] = p, ["size"] = b.Length, ["sha256"] = Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant() });
        files[ManifestName] = DeterministicJson.ToBytes(new JsonObject { ["tool"] = "Omegia", ["version"] = o.ToolVersion, ["files"] = inventory });
        var full = Path.GetFullPath(o.OutputDir);
        var tooLong = files.Keys.Where(p => Path.Combine(full, p).Length > MaxWindowsPath).ToList();
        if (tooLong.Count > 0) throw new PublishRefusedException("pathTooLong", tooLong[0]);

        var (written, unchanged, removed) = WriteModule(full, files, o.ConfirmNonEmpty, ct);
        if (o.Lms != LmsTarget.None)
        {
            zip = Path.Combine(Path.GetDirectoryName(full)!, Path.GetFileName(full) + ".zip");
            WriteZip(zip, files);
        }
        return new PublishResult(full, zip, written, unchanged, removed, files.Values.Sum(b => (long)b.Length), sw.Elapsed, notes) { Saved = saved };
    }

    /// <summary>Une langue du cours : ses diapositives, ses réglages et son contenu, rangés dans `files`.</summary>
    private static Assembled Assemble(CourseVersion v, PublishOptions o, SortedDictionary<string, byte[]> files, SortedSet<string> caps, List<string> notes, IReadOnlyCollection<string>? only, CancellationToken ct)
    {
        var lang = (string?)v.Project.Course["lang"] ?? "fr";
        var title = v.Title ?? (string?)v.Project.Course["title"] ?? "Module";
        var allSlides = ((v.Model["slides"] as JsonArray) ?? new JsonArray()).OfType<JsonObject>().ToList();
        var slides = only == null ? allSlides : allSlides.Where(s => only.Contains((string)s["key"]!)).ToList();
        if (slides.Count == 0) throw new PublishRefusedException("noSlides", "aucune diapositive à publier");

        // ---- diapositives
        var docs = DocsContent.Config(v.Project, v.ContentDir, files, notes); // un objet lié au même fichier ouvrira le document joint, où que soit l'original
        var joined = docs.OfType<JsonObject>().Where(d => d["path"] != null).Select(d => (Name: (string)d["name"]!, Path: (string?)d["path"])).ToList(); var rel = new HashSet<string>(StringComparer.Ordinal);
        static string Base(string p) => Uri.UnescapeDataString(p.Replace('\\', '/').Split('/')[^1]);
        var courseSlides = new JsonArray();
        var searchInput = new List<(JsonObject, string, bool)>();
        var n = 0;
        foreach (var s in slides)
        {
            ct.ThrowIfCancellationRequested();
            var key = (string)s["key"]!;
            var set = v.Project.Slides[key] as JsonObject;
            var t = PlayerConfigBuilder.SlideTitle(s, set);
            if (t.Length == 0) t = (lang.StartsWith("fr", StringComparison.OrdinalIgnoreCase) ? "Diapositive " : "Slide ") + (++n).ToString(System.Globalization.CultureInfo.InvariantCulture);
            else n++;
            var hidden = PlayerConfigBuilder.SlideHidden(s, set);
            var output = v.Scene.Compile(v.Model, s);
            output.Payload["slide"]!["hidden"] = hidden;
            if (ReadingOrder.Saved(set) != null) output.Payload["slide"]!["readingOrder"] = new JsonArray(ReadingOrder.Of(s, set).Select(x => (JsonNode)x).ToArray());
            output.Payload["slide"]!["title"]!["auto"] = t;
            // les commentaires sont le texte de l'auteur : ils ne sortent dans le module que s'il choisit de les montrer
            if ((bool?)v.Project.Course["showNotes"] != true) (output.Payload["slide"] as JsonObject)!.Remove("notes");
            var file = "data/s/" + SafeName(key) + ".js";
            foreach (var a in FileActions(output.Payload)) if (joined.FirstOrDefault(d => string.Equals((string)d.Name, Base((string)a["path"]!), StringComparison.OrdinalIgnoreCase)) is { Path: { } to }) { rel.Add((string)a["path"]!); a["path"] = to; }
            files[file] = Put("s/" + key, output.Payload);
            foreach (var a in output.Assets) files[a.Path] = a.Bytes;
            courseSlides.Add(new JsonObject { ["key"] = key, ["title"] = t, ["hidden"] = hidden, ["file"] = file });
            searchInput.Add((s, t, hidden));
            if (s.ToJsonString().Contains("\"kind\":\"math\"", StringComparison.Ordinal)) caps.Add("mathml");
            if (set != null) QuizContent.AddTo(files, v.ContentDir, set, notes);
            foreach (var f in LinkedFiles(s).Where(f => !rel.Contains(f))) CopyLinked(f, v.PresentationDir, files, notes);
        }
        var std = o.Lms switch { LmsTarget.Scorm12 => "scorm12", LmsTarget.None => null, LmsTarget.Xapi => "xapi", LmsTarget.Cmi5 => "cmi5", LmsTarget.Aicc => "aicc", _ => "scorm2004" };
        var course = new JsonObject
        {
            ["format"] = "loriot.course", ["version"] = 1, ["title"] = title, ["lang"] = lang, ["product"] = "Omegia",
            ["slideSize"] = v.Model["slideSize"]?.DeepClone(), ["slides"] = courseSlides,
            ["capabilities"] = new JsonArray(caps.Select(c => (JsonNode)c).ToArray()),
        };
        NarrationContent.AddTo(files, v.ContentDir, NarrationContent.Load(v.ContentDir), slides.Select(s => (string)s["key"]!).ToList(), notes);
        files["data/course.js"] = Put("course", course);
        var cfg = PlayerConfigBuilder.Build(v.Project, slides, std, lang, v.ContentDir); var owner = o.Mark ?? (v.Project, v.ContentDir); if (Protection.Mark(owner.Project, owner.ContentDir, files, notes) is { } mark) cfg["mark"] = mark; if (LookContent.Config(owner.Project, owner.ContentDir, LookContent.Deck(v.Model), files, notes) is { } look) cfg["look"] = look;
        if (o.Review) cfg["review"] = new JsonObject { ["course"] = v.Project.ProjectId };
        if (docs.Count > 0) cfg["docs"] = docs; if (GlossaryContent.Clean(v.Project.Course["glossary"] as JsonArray, true) is { Count: > 0 } gloss) cfg["glossary"] = gloss;
        SpeakerContent.Config(v.Project, slides.Select(s => (string)s["key"]!), v.ContentDir, cfg, files, notes);
        foreach (var sl in slides) if (WebContent.Config(v.Project, (string)sl["key"]!, v.ContentDir, files, notes, v.Model, sl) is { Count: > 0 } web) { var key = (string)sl["key"]!; var at = (JsonObject)cfg["slides"]!; if (at[key] is not JsonObject one) at[key] = one = new JsonObject(); one["web"] = web; }
        files["data/player.js"] = Put("player", cfg);
        files["data/search.js"] = Put("search", SearchIndexBuilder.Build(searchInput, o.IndexNotes || (bool?)v.Project.Course["indexNotes"] == true));
        files["a11y.html"] = Encoding.UTF8.GetBytes(A11yReport(title, lang, slides));
        var graded = slides.Any(s => QuizContent.GradedContent(v.ContentDir, (v.Project.Slides[(string)s["key"]!] as JsonObject)?["content"] as JsonObject));
        return new Assembled(lang, title, v.Project, files, graded, PlayerConfigBuilder.StructureVersion(slides, NarrationContent.Load(v.ContentDir)), slides.Any(s => WebContent.Hosted(v.Model, s).Any()));
    }

    // ------------------------------------------------------------------ écriture
    private static (int, int, int) WriteModule(string dir, SortedDictionary<string, byte[]> files, bool confirmNonEmpty, CancellationToken ct)
    {
        var manifestPath = Path.Combine(dir, ManifestName);
        var isOurs = File.Exists(manifestPath);
        if (Directory.Exists(dir) && !isOurs && Directory.EnumerateFileSystemEntries(dir).Any() && !confirmNonEmpty)
            throw new PublishRefusedException("targetNotEmpty", dir);
        if (!Directory.Exists(dir))
        {
            // Première publication : dossier temporaire voisin puis renommage ; annulation = dossier temporaire supprimé.
            var tmp = dir + ".omegia-tmp-" + Convert.ToHexString(RandomNumberGenerator.GetBytes(3)).ToLowerInvariant();
            try
            {
                foreach (var (p, b) in files) { ct.ThrowIfCancellationRequested(); WriteFile(Path.Combine(tmp, p), b); }
                Directory.Move(tmp, dir);
            }
            catch { try { Directory.Delete(tmp, true); } catch (IOException) { } throw; }
            return (files.Count, 0, 0);
        }
        var previous = new HashSet<string>(StringComparer.Ordinal);
        if (isOurs)
            try
            {
                foreach (var f in (JsonNode.Parse(File.ReadAllText(manifestPath))!["files"] as JsonArray) ?? new JsonArray())
                    if ((string?)f?["path"] is { } p && Loriot.Project.ProjectArchive.IsSafe(p)) previous.Add(p);
            }
            catch (JsonException) { }
        int written = 0, same = 0, removed = 0;
        // Ordre : données et actifs d'abord, lanceur et inventaire en dernier (module cohérent à tout instant).
        foreach (var (p, b) in files.OrderBy(kv => kv.Key == "index.html" || kv.Key == ManifestName ? 1 : 0))
        {
            ct.ThrowIfCancellationRequested();
            var target = Path.Combine(dir, p);
            if (File.Exists(target) && new FileInfo(target).Length == b.Length && File.ReadAllBytes(target).AsSpan().SequenceEqual(b)) { same++; continue; }
            WriteFile(target, b); written++;
        }
        foreach (var stale in previous.Where(p => !files.ContainsKey(p)))
        {
            var t = Path.GetFullPath(Path.Combine(dir, stale));
            if (!t.StartsWith(dir + Path.DirectorySeparatorChar, StringComparison.Ordinal)) continue;
            try { if (File.Exists(t)) { File.Delete(t); removed++; } } catch (IOException) { }
        }
        return (written, same, removed);
    }

    private static void WriteFile(string path, byte[] b)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        AtomicFile.Write(path, b);
    }

    private static void WriteZip(string zipPath, SortedDictionary<string, byte[]> files)
    {
        var tmp = zipPath + ".tmp";
        var fixedTime = new DateTimeOffset(2020, 1, 1, 0, 0, 0, TimeSpan.Zero);
        using (var fs = File.Create(tmp))
        using (var z = new ZipArchive(fs, ZipArchiveMode.Create))
            foreach (var (p, b) in files)
            {
                var e = z.CreateEntry(p, CompressionLevel.Optimal); e.LastWriteTime = fixedTime;
                using var s = e.Open(); s.Write(b);
            }
        File.Move(tmp, zipPath, overwrite: true);
    }

    // ------------------------------------------------------------------ contenus
    private static readonly JsonSerializerOptions JsOpts = new() { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.Default };

    /// <summary>`LRT.put("clé", "<json>")` : chaîne JSON échappée (ASCII), insérable dans un script classique.</summary>
    public static byte[] Put(string key, JsonNode value) =>
        Encoding.UTF8.GetBytes("LRT.put(" + JsonSerializer.Serialize(key, JsOpts) + "," + JsonSerializer.Serialize(DeterministicJson.ToText(value).TrimEnd('\n'), JsOpts) + ");\n");

    private static byte[] Xml(System.Xml.Linq.XDocument d)
    {
        using var ms = new MemoryStream();
        using (var w = System.Xml.XmlWriter.Create(ms, new System.Xml.XmlWriterSettings { Encoding = new UTF8Encoding(false), Indent = true, NewLineChars = "\n" })) d.Save(w);
        return ms.ToArray();
    }

    /// <summary>Nom de fichier ASCII sûr (F-145 : caractères non ASCII normalisés).</summary>
    public static string SafeName(string s)
    {
        var d = Regex.Replace(s.Normalize(NormalizationForm.FormD), @"\p{Mn}", "");
        return Regex.Replace(d, @"[^A-Za-z0-9._-]", "_");
    }

    private static IEnumerable<JsonObject> FileActions(JsonNode? n) => n switch
    {
        JsonObject o => ((string?)(o["kind"] is JsonValue k && k.TryGetValue<string>(out var s) ? s : null) == "file" && o["path"] is JsonValue ? new[] { o } : Array.Empty<JsonObject>()).Concat(o.Select(x => x.Value).ToList().SelectMany(FileActions)),
        JsonArray a => a.ToList().SelectMany(FileActions), _ => Array.Empty<JsonObject>(),
    };
    private static IEnumerable<string> LinkedFiles(JsonNode? n)
    {
        switch (n)
        {
            case JsonObject o:
                if ((string?)o["kind"] == "file" && (string?)o["path"] is { } p) yield return p;
                foreach (var (_, v) in o) foreach (var x in LinkedFiles(v)) yield return x;
                break;
            case JsonArray a: foreach (var v in a) foreach (var x in LinkedFiles(v)) yield return x; break;
        }
    }

    /// <summary>Fichier voisin lié par chemin relatif (F-029) : copié sous files/ en conservant l'arborescence.</summary>
    private static void CopyLinked(string rel, string? presDir, SortedDictionary<string, byte[]> files, List<string> notes)
    {
        var norm = rel.Replace('\\', '/').TrimStart('/');
        if (presDir == null || !Loriot.Project.ProjectArchive.IsSafe(norm)) { notes.Add("lienNonCopie:" + rel); return; }
        var src = Path.GetFullPath(Path.Combine(presDir, norm));
        if (!src.StartsWith(Path.GetFullPath(presDir), StringComparison.Ordinal) || !File.Exists(src)) { notes.Add("lienCasse:" + rel); return; }
        files["files/" + string.Join('/', norm.Split('/').Select(SafeName))] = File.ReadAllBytes(src);
    }

    private static string ReadAuthorZone(string index)
    {
        if (!File.Exists(index)) return "";
        var t = File.ReadAllText(index);
        if (!t.Contains(AuthorStart, StringComparison.Ordinal)) t = t.Replace(FormerName.Of(AuthorStart), AuthorStart, StringComparison.Ordinal).Replace(FormerName.Of(AuthorEnd), AuthorEnd, StringComparison.Ordinal);
        var a = t.IndexOf(AuthorStart, StringComparison.Ordinal); var b = t.IndexOf(AuthorEnd, StringComparison.Ordinal);
        return a >= 0 && b > a ? t[(a + AuthorStart.Length)..b].Trim('\n') : "";
    }

    private static string H(string s) => WebUtility.HtmlEncode(s);

    public const string Csp = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data: blob:; connect-src 'none'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

    public static string IndexHtml(string title, string lang, string boot, string lrt, string css, IEnumerable<string> caps, string author, bool tracking = false, bool languages = false, bool locked = false, bool remote = false)
    {
        var fr = lang.StartsWith("fr", StringComparison.OrdinalIgnoreCase);
        var noscript = fr ? "Ce module a besoin de JavaScript. Activez-le dans votre navigateur, puis rechargez la page." : "This module needs JavaScript. Turn it on in your browser, then reload the page.";
        var unsupT = fr ? "Votre navigateur ne peut pas afficher ce module" : "Your browser cannot display this module";
        var unsupB = fr ? "Ce module utilise des fonctions récentes du web. Ouvrez-le avec une version à jour de Chrome, Edge, Firefox ou Safari." : "This module uses recent web features. Open it with an up-to-date version of Chrome, Edge, Firefox or Safari.";
        var csp = tracking ? Csp.Replace("connect-src 'none'", "connect-src 'self' https: http:", StringComparison.Ordinal) : Csp; if (remote) csp = csp.Replace("frame-src 'self'", "frame-src 'self' https: http:", StringComparison.Ordinal);
        var sb = new StringBuilder();
        sb.Append("<!DOCTYPE html>\n<html lang=\"").Append(H(lang)).Append("\">\n<head>\n<meta charset=\"utf-8\">\n")
          .Append("<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n")
          .Append("<meta http-equiv=\"Content-Security-Policy\" content=\"").Append(csp).Append("\">\n")
          .Append("<meta name=\"generator\" content=\"Omegia\">\n")
          .Append("<title>").Append(H(title)).Append("</title>\n")
          .Append("<link rel=\"stylesheet\" href=\"").Append(css).Append("\">\n")
          .Append("<script src=\"").Append(boot).Append("\" data-runtime=\"").Append(lrt).Append("\" data-lrt-caps=\"").Append(string.Join(',', caps)).Append("\" defer></script>\n")
          .Append(AuthorStart).Append('\n');
        if (author.Length > 0) sb.Append(author).Append('\n');
        sb.Append(AuthorEnd).Append('\n')
          .Append("</head>\n<body>\n")
          .Append("<noscript><p>").Append(H(noscript)).Append("</p></noscript>\n")
          .Append("<section id=\"lrt-unsupported\" hidden><h1>").Append(H(unsupT)).Append("</h1><p>").Append(H(unsupB)).Append("</p></section>\n")
          .Append("<div id=\"lrt-root\"").Append(languages ? " data-langs=\"1\"" : "").Append(locked ? " data-lock=\"1\"" : "").Append("></div>\n</body>\n</html>\n");
        return sb.ToString();
    }

    private static string A11yReport(string title, string lang, IReadOnlyList<JsonObject> slides)
    {
        var fr = lang.StartsWith("fr", StringComparison.OrdinalIgnoreCase);
        var missing = new List<string>();
        foreach (var s in slides)
            foreach (var n in Nodes(s["layers"]))
                if ((string?)n["kind"] is "picture" or "chart" or "static" && string.IsNullOrWhiteSpace((string?)n["altText"]) && (bool?)n["decorative"] != true)
                    missing.Add($"{(string?)s["key"]} — {(string?)n["name"]}");
        var sb = new StringBuilder();
        sb.Append("<!DOCTYPE html>\n<html lang=\"").Append(H(lang)).Append("\"><head><meta charset=\"utf-8\"><title>")
          .Append(H((fr ? "Accessibilité — " : "Accessibility — ") + title)).Append("</title></head><body><main><h1>")
          .Append(H(fr ? "Rapport d'accessibilité (contrôle automatique)" : "Accessibility report (automated check)")).Append("</h1><p>")
          .Append(H(fr ? "Cible : RGAA 4.1 / WCAG 2.1 niveau AA. Une revue manuelle complète ce contrôle." : "Target: WCAG 2.1 level AA. A manual review completes this check.")).Append("</p><h2>")
          .Append(H(fr ? "Images sans texte alternatif" : "Images without alternative text")).Append("</h2>");
        if (missing.Count == 0) sb.Append("<p>").Append(H(fr ? "Aucune." : "None.")).Append("</p>");
        else { sb.Append("<ul>"); foreach (var m in missing) sb.Append("<li>").Append(H(m)).Append("</li>"); sb.Append("</ul>"); }
        sb.Append("</main></body></html>\n");
        return sb.ToString();
    }

    internal static IEnumerable<JsonObject> Nodes(JsonNode? layers)
    {
        if (layers is not JsonArray a) yield break;
        foreach (var n in a.OfType<JsonObject>())
        {
            yield return n;
            foreach (var c in Nodes(n["children"])) yield return c;
        }
    }

    private static string Licences(IReadOnlyList<string> extra)
    {
        var sb = new StringBuilder();
        sb.Append("Omegia — runtime du module publié (licence MIT). Aucune dépendance d'exécution tierce.\n\n");
        foreach (var e in extra) sb.Append(e).Append("\n\n");
        return sb.ToString();
    }
}
