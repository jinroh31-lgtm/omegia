using System.Text.Json.Nodes;

namespace Loriot.Project;

/// <summary>L'application s'est appelée « Eapsilon » jusqu'à la version 0.34.0 : ses fichiers restent lisibles et prennent le nouveau nom au prochain enregistrement.</summary>
public static class FormerName
{
    public const string Old = "eapsilon", New = "omegia";
    /// <summary>Format du fichier, écrit sous son nom actuel dans l'objet lui-même.</summary>
    public static string? Format(JsonObject? o)
    {
        if (o?["format"] is not JsonValue v || !v.TryGetValue<string>(out var f)) return null; if (!f.StartsWith(Old + ".", StringComparison.Ordinal)) return f;
        f = New + f[Old.Length..]; o["format"] = f; return f;
    }
    public static string Of(string current) => current.Replace(New, Old, StringComparison.Ordinal);
}
