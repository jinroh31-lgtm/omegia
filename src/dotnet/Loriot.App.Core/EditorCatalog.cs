using System.Text.Json.Nodes;

namespace Loriot.App;

/// <summary>Type de contenu proposé par l'accueil (F-181), découvert par manifeste d'éditeur (cadre F-185, L3).</summary>
public sealed record ContentType(string Id, string LabelFr, string LabelEn, string Icon, int Lot, bool NeedsHost);

/// <summary>
/// Catalogue des types de contenu : construit à partir des manifestes `editors/*.json` installés, sans énumération figée.
/// En L1, seul le type « cours » (intégré) est livré ; un éditeur de test ajouté apparaît sans modifier l'accueil.
/// </summary>
public static class EditorCatalog
{
    public static readonly ContentType Course = new("course", "Cours à partir d'une présentation", "Course from a presentation", "house", 1, true);

    public static IReadOnlyList<ContentType> Discover(string editorsDir, Func<int, bool> delivered, bool safeMode = false)
    {
        var list = new List<ContentType> { Course };
        if (safeMode || !Directory.Exists(editorsDir)) return list;
        foreach (var f in Directory.EnumerateFiles(editorsDir, "*.json").OrderBy(x => x, StringComparer.Ordinal))
        {
            try
            {
                var o = JsonNode.Parse(File.ReadAllText(f)) as JsonObject;
                if (Loriot.Project.FormerName.Format(o) != "omegia.editor") continue;
                var t = new ContentType((string)o!["id"]!, (string?)o["label"]?["fr"] ?? (string)o["id"]!, (string?)o["label"]?["en"] ?? (string)o["id"]!,
                    (string?)o["icon"] ?? "puzzle-piece", (int?)o["lot"] ?? 1, (bool?)o["needsHost"] ?? false);
                if (delivered(t.Lot) && list.All(x => x.Id != t.Id)) list.Add(t);
            }
            catch (System.Text.Json.JsonException) { }
        }
        return list;
    }
}
