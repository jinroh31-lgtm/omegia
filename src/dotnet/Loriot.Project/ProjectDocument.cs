using System.Text.Json.Nodes;

namespace Loriot.Project;

/// <summary>
/// `project.json` (IF-1 ProjectFile) manipulé en nœuds JSON : champs inconnus conservés (version mineure ultérieure),
/// accès typés pour les réglages que l'application modifie (cours, diapositives, publication).
/// </summary>
public sealed class ProjectDocument
{
    public const string Format = "loriot.project";
    public const int SupportedMajor = 1;
    public const string CurrentSchemaVersion = "1.0.0";

    public JsonObject Root { get; }

    public ProjectDocument(JsonObject root) { Root = root; }

    public static ProjectDocument New(string projectId, string presentationRelativePath, string title, string lang = "fr")
    {
        var root = new JsonObject
        {
            ["format"] = Format,
            ["schemaVersion"] = CurrentSchemaVersion,
            ["projectId"] = projectId,
            ["presentation"] = new JsonObject { ["relativePath"] = presentationRelativePath, ["fingerprint"] = "", ["slideIdsKnown"] = new JsonArray() },
            ["course"] = new JsonObject
            {
                ["title"] = title, ["lang"] = lang, ["navigation"] = "free", ["resume"] = "prompt", ["stateOnReturn"] = "final",
                ["autoStart"] = true,
            },
            ["slides"] = new JsonObject(),
            ["publish"] = new JsonArray(),
        };
        return new ProjectDocument(root);
    }

    public string ProjectId => (string?)Root["projectId"] ?? "";
    public string SchemaVersion => (string?)Root["schemaVersion"] ?? "0.0.0";

    public int SchemaMajor => int.TryParse(SchemaVersion.Split('.')[0], out var m) ? m : 0;

    /// <summary>Projet d'une version majeure supérieure : ouverture en lecture seule (F-211).</summary>
    public bool IsFromNewerMajor => SchemaMajor > SupportedMajor;

    public JsonObject Course => (Root["course"] as JsonObject) ?? (JsonObject)(Root["course"] = new JsonObject());
    public JsonObject Slides => (Root["slides"] as JsonObject) ?? (JsonObject)(Root["slides"] = new JsonObject());
    public JsonObject Presentation => (Root["presentation"] as JsonObject) ?? (JsonObject)(Root["presentation"] = new JsonObject());

    public static string SlideKey(long sldId) => "s" + sldId.ToString(System.Globalization.CultureInfo.InvariantCulture);

    public JsonObject Slide(string key)
    {
        if (Slides[key] is JsonObject o) return o;
        var n = new JsonObject();
        Slides[key] = n;
        return n;
    }

    /// <summary>
    /// Suit la présentation (N1) : ordre des clés = ordre des diapositives ; une diapositive supprimée dans l'hôte garde
    /// ses réglages sous `ext.orphanSlides` (réassociation possible, F-205), une nouvelle reçoit les réglages par défaut.
    /// </summary>
    public void SyncSlideOrder(IReadOnlyList<long> slideIds)
    {
        var old = Slides;
        var fresh = new JsonObject();
        foreach (var id in slideIds)
        {
            var key = SlideKey(id);
            var node = old[key];
            if (node != null) old.Remove(key);
            else if ((Root["ext"]?["orphanSlides"] as JsonObject)?[key] is { } back) { ((JsonObject)Root["ext"]!["orphanSlides"]!).Remove(key); node = back; } // suppression annulée dans l'hôte
            fresh[key] = node ?? new JsonObject();
        }
        if (old.Count > 0)
        {
            var ext = (Root["ext"] as JsonObject) ?? (JsonObject)(Root["ext"] = new JsonObject());
            var orphans = (ext["orphanSlides"] as JsonObject) ?? (JsonObject)(ext["orphanSlides"] = new JsonObject());
            foreach (var kv in old.ToList()) { old.Remove(kv.Key); orphans[kv.Key] = kv.Value; }
        }
        Root["slides"] = fresh;
        var known = new JsonArray();
        foreach (var id in slideIds) known.Add(id);
        Presentation["slideIdsKnown"] = known;
    }

    public byte[] ToBytes() => DeterministicJson.ToBytes(Root);

    public static ProjectDocument Parse(byte[] data)
    {
        var node = JsonNode.Parse(data) as JsonObject ?? throw new InvalidDataException("project.json : objet attendu");
        if ((string?)node["format"] != Format) throw new InvalidDataException("project.json : format inconnu");
        if (string.IsNullOrEmpty((string?)node["projectId"])) throw new InvalidDataException("project.json : identifiant manquant");
        return new ProjectDocument(node);
    }
}
