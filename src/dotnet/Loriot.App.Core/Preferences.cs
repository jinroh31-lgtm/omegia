using System.Text.Json.Nodes;
using Loriot.Project;

namespace Loriot.App;

/// <summary>
/// Préférences centralisées (F-186) dans %LOCALAPPDATA%\loriot\preferences.json : fichier corrompu ⇒ valeurs par défaut
/// restaurées et copie conservée ; import et export ; aucune télémétrie (aucune option ne l'active).
/// </summary>
public sealed class Preferences
{
    public string Language { get; set; } = "host";
    public int AutosaveMinutes { get; set; } = 1;
    public int HistoryQuotaMb { get; set; } = 200;
    public string PublishFolder { get; set; } = "";
    public string Quality { get; set; } = "standard";
    /// <summary>Ouvrir le cours d'accueil au démarrage.</summary>
    public bool Tutorial { get; set; } = true;
    public List<string> Recent { get; set; } = new();
    public string? CorruptBackup { get; private set; }

    public static string PathIn(string localRoot) => Path.Combine(localRoot, "preferences.json");

    public static Preferences Load(string localRoot)
    {
        var f = PathIn(localRoot);
        if (!File.Exists(f)) return new Preferences();
        try { return FromJson(JsonNode.Parse(File.ReadAllText(f)) as JsonObject ?? throw new InvalidDataException()); }
        catch (Exception e) when (e is System.Text.Json.JsonException or InvalidDataException or InvalidOperationException or FormatException)
        {
            var copy = f + ".illisible-" + DateTime.UtcNow.ToString("yyyyMMddTHHmmss", System.Globalization.CultureInfo.InvariantCulture);
            File.Copy(f, copy, overwrite: true);
            return new Preferences { CorruptBackup = copy };
        }
    }

    public void Save(string localRoot) => AtomicFile.Write(PathIn(localRoot), DeterministicJson.ToBytes(ToJson()));

    public JsonObject ToJson() => new()
    {
        ["format"] = "omegia.preferences", ["version"] = 1, ["language"] = Language, ["autosaveMinutes"] = AutosaveMinutes,
        ["historyQuotaMb"] = HistoryQuotaMb, ["publishFolder"] = PublishFolder, ["quality"] = Quality, ["tutorial"] = Tutorial,
        ["recent"] = new JsonArray(Recent.Select(r => (JsonNode)r).ToArray()),
    };

    public static Preferences FromJson(JsonObject o)
    {
        if (Loriot.Project.FormerName.Format(o) != "omegia.preferences") throw new InvalidDataException("format");
        var p = new Preferences
        {
            Language = (string?)o["language"] is "fr" or "en" or "host" ? (string)o["language"]! : "host",
            AutosaveMinutes = Math.Clamp((int?)o["autosaveMinutes"] ?? 1, 1, 60),
            HistoryQuotaMb = Math.Clamp((int?)o["historyQuotaMb"] ?? 200, 10, 10_000),
            PublishFolder = (string?)o["publishFolder"] ?? "",
            Quality = (string?)o["quality"] ?? "standard", Tutorial = (bool?)o["tutorial"] ?? true,
        };
        if (o["recent"] is JsonArray a) p.Recent = a.Select(x => (string?)x).OfType<string>().Take(20).ToList();
        return p;
    }

    public void Export(string path) => AtomicFile.Write(path, DeterministicJson.ToBytes(ToJson()));
    public static Preferences Import(string path) => FromJson(JsonNode.Parse(File.ReadAllText(path)) as JsonObject ?? throw new InvalidDataException());

    /// <summary>Travaux récents : le plus récent en tête ; un fichier disparu est retiré (avec message, F-181).</summary>
    public IReadOnlyList<string> PruneRecent(Func<string, bool> exists)
    {
        var removed = Recent.Where(r => !exists(r)).ToList();
        Recent.RemoveAll(r => removed.Contains(r));
        return removed;
    }

    public void Touch(string path)
    {
        Recent.RemoveAll(r => string.Equals(r, path, StringComparison.OrdinalIgnoreCase));
        Recent.Insert(0, path);
        if (Recent.Count > 20) Recent.RemoveRange(20, Recent.Count - 20);
    }
}
