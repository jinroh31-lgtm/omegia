using System.Text.Json.Nodes;
using Loriot.Project;

namespace Loriot.Publish.Module;

/// <summary>
/// Quiz attachés aux diapositives (F-058) : `contents/&lt;id&gt;.quiz.json` + fichiers de `media/` dans le dossier du projet.
/// Publication : `data/q/&lt;id&gt;.js` et `media/…` ; un quiz partagé par deux diapositives n'est écrit qu'une fois.
/// </summary>
public sealed record ContentKind(string Prop, string Format, string Suffix, string Folder)
{
    public static readonly ContentKind Quiz = new("quiz", "eapsilon.quiz", ".quiz.json", "q"), Activity = new("activity", "eapsilon.activity", ".activity.json", "a"), Dialogue = new("dialogue", "eapsilon.dialogue", ".dialogue.json", "d"), Book = new("book", "eapsilon.book", ".book.json", "b");
    public static readonly ContentKind[] All = { Quiz, Activity, Dialogue, Book };
    /// <summary>Nature du contenu attaché à une diapositive ; quiz par défaut (projets d'avant les activités).</summary>
    public static ContentKind Of(JsonObject? content) => content?["activity"] is not null ? Activity : content?["dialogue"] is not null ? Dialogue : content?["book"] is not null ? Book : Quiz;
}

/// <summary>Lecture et publication des contenus attachés : quiz et activités partagent le même rangement.</summary>
public static class QuizContent
{
    public const string Format = "eapsilon.quiz";
    public const string Suffix = ".quiz.json";

    public static string FileOf(string contentDir, string id, ContentKind? kind = null) => Path.Combine(contentDir, "contents", ModulePublisher.SafeName(id) + (kind ?? ContentKind.Quiz).Suffix);
    /// <summary>Contenu attaché à une diapositive, quelle que soit sa nature.</summary>
    public static JsonObject? Attached(string? contentDir, JsonObject? content) { var k = ContentKind.Of(content); return Load(contentDir, (string?)content?[k.Prop], k); }

    public static JsonObject? Load(string? contentDir, string? id, ContentKind? kind = null)
    {
        if (contentDir == null || string.IsNullOrEmpty(id)) return null;
        var f = FileOf(contentDir, id, kind);
        try { return File.Exists(f) && JsonNode.Parse(File.ReadAllText(f)) is JsonObject o && (string?)o["format"] == (kind ?? ContentKind.Quiz).Format ? o : null; }
        catch (System.Text.Json.JsonException) { return null; }
    }

    /// <summary>Quiz noté : au moins une question notée (les enquêtes comptent pour l'achèvement seulement).</summary>
    public static bool Graded(JsonObject q) => (string?)q["kind"] == "graded" &&
        ((q["groups"] as JsonArray) ?? new()).OfType<JsonObject>().Where(g => (string?)g["mode"] != "excluded")
            .SelectMany(g => ((g["questions"] as JsonArray) ?? new()).OfType<JsonObject>())
            .Any(x => (bool?)x["survey"] != true && (string?)x["type"] is not ("info" or "essay" or "likert" or null));

    /// <summary>Contenu attaché noté : quiz ou dialogue dont l'évaluation est activée.</summary>
    public static bool GradedContent(string? contentDir, JsonObject? content) => Attached(contentDir, content) is { } q && (ContentKind.Of(content) == ContentKind.Quiz ? Graded(q) : ContentKind.Of(content) == ContentKind.Dialogue && (bool?)q["score"]?["on"] == true);

    public static IEnumerable<string> MediaRefs(JsonNode? n)
    {
        switch (n)
        {
            case JsonObject o:
                if (o["ref"] is JsonValue v && v.TryGetValue<string>(out var r)) yield return r;
                foreach (var (_, c) in o) foreach (var x in MediaRefs(c)) yield return x;
                break;
            case JsonArray a: foreach (var c in a) foreach (var x in MediaRefs(c)) yield return x; break;
        }
    }

    /// <summary>Fichier d'un média du projet, ou null (absent, ou chemin hors de `media/`).</summary>
    public static string? MediaFile(string contentDir, string reference)
    {
        if (!reference.StartsWith("media/", StringComparison.Ordinal) || !ProjectArchive.IsSafe(reference)) return null;
        var f = Path.Combine(contentDir, reference.Replace('/', Path.DirectorySeparatorChar));
        return File.Exists(f) ? f : null;
    }

    internal static void AddTo(SortedDictionary<string, byte[]> files, string? contentDir, JsonObject settings, List<string> notes)
    {
        var kind = ContentKind.Of(settings["content"] as JsonObject); var id = (string?)settings["content"]?[kind.Prop]; if (id == null) return;
        var q = Load(contentDir, id, kind); if (q == null) { notes.Add("quizIntrouvable:" + id); return; }
        var copy = (JsonObject)q.DeepClone(); copy.Remove("check");
        files[$"data/{kind.Folder}/" + ModulePublisher.SafeName(id) + ".js"] = ModulePublisher.Put(kind.Folder + "/" + id, copy);
        foreach (var r in MediaRefs(copy).Distinct(StringComparer.Ordinal))
            if (MediaFile(contentDir!, r) is { } f) files[r] = File.ReadAllBytes(f); else notes.Add("mediaIntrouvable:" + r);
    }

    /// <summary>Réglages de lecture du quiz d'une diapositive ; null si aucun quiz lisible.</summary>
    internal static JsonObject? Config(string? contentDir, JsonObject? settings, IReadOnlySet<string> keys)
    {
        if (settings?["content"] is not JsonObject c || Attached(contentDir, c) is not { } q) return null;
        if (ContentKind.Of(c) == ContentKind.Book)
            return new JsonObject { ["kind"] = "book", ["book"] = (string?)c["book"], ["graded"] = false, ["gate"] = (string?)c["gate"] is "attempt" ? "attempt" : "none", ["onPass"] = new JsonObject { ["kind"] = "next" }, ["onFail"] = new JsonObject { ["kind"] = "next" } };
        if (ContentKind.Of(c) == ContentKind.Activity)
            return new JsonObject { ["kind"] = "activity", ["activity"] = (string?)c["activity"], ["graded"] = false, ["gate"] = (string?)c["gate"] is "attempt" ? "attempt" : "none", ["drive"] = (bool?)q["drive"] ?? (bool?)q["def"]?["drive"] ?? false, ["onPass"] = new JsonObject { ["kind"] = "next" }, ["onFail"] = new JsonObject { ["kind"] = "next" } };
        JsonNode Target(string k)
        {
            if (c[k] is not JsonObject t) return new JsonObject { ["kind"] = "next" };
            return (string?)t["kind"] == "slide" && !keys.Contains((string?)t["slide"] ?? "") ? new JsonObject { ["kind"] = "next" } : t.DeepClone();
        }
        var kind = ContentKind.Of(c); return new JsonObject { ["kind"] = kind.Prop, [kind.Prop] = (string?)c[kind.Prop], ["graded"] = GradedContent(contentDir, c), ["gate"] = (string?)c["gate"] ?? "none", ["onPass"] = Target("onPass"), ["onFail"] = Target("onFail") };
    }

    /// <summary>Quiz publié seul (F-185) : module d'une diapositive vide portant le quiz.</summary>
    public static (JsonObject Model, ProjectDocument Project) Standalone(JsonObject quiz, ContentKind? kind = null)
    {
        const string key = "s1"; var title = (string?)quiz["title"] ?? "Quiz"; var id = (string?)quiz["id"] ?? "quiz";
        var model = new JsonObject
        {
            ["format"] = "loriot.model", ["slideSize"] = new JsonObject { ["cx"] = 12192000, ["cy"] = 6858000 }, ["fonts"] = new JsonArray(), ["media"] = new JsonArray(),
            ["slides"] = new JsonArray(new JsonObject
            {
                ["key"] = key, ["index"] = 0, ["hidden"] = false, ["title"] = new JsonObject { ["auto"] = title, ["source"] = "title" }, ["background"] = new JsonObject { ["type"] = "solid", ["color"] = "FFFFFFFF" },
                ["layers"] = new JsonArray(), ["readingOrder"] = new JsonArray(), ["timing"] = new JsonObject { ["main"] = new JsonArray(), ["interactive"] = new JsonArray(), ["withSlide"] = new JsonArray() },
            }),
        };
        var p = ProjectDocument.New(id, "", title, (string?)quiz["lang"] ?? "fr");
        p.Slide(key)["content"] = new JsonObject { [(kind ?? ContentKind.Quiz).Prop] = id, ["gate"] = "none" };
        return (model, p);
    }
}
