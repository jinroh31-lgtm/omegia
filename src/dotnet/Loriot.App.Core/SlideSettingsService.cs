using System.Globalization;
using System.Text.Json.Nodes;
using Loriot.Project;

namespace Loriot.App;

/// <summary>Valeur d'un réglage pour une sélection : unique ou « valeurs mixtes » (F-049).</summary>
public sealed record FieldValue(bool Mixed, JsonNode? Value, IReadOnlyList<string> Distinct);

/// <summary>
/// Réglages par diapositive, pour une ou plusieurs diapositives (F-049 à F-055) : lecture avec valeurs mixtes,
/// application à toute la sélection (une seule entrée d'annulation), suivi de la présentation (ajouts, suppressions,
/// déplacements), nombre de diapositives et durée estimée.
/// </summary>
public sealed class SlideSettingsService
{
    public static readonly string[] Fields = { "titleOverride", "hidden", "advance.mode", "advance.afterMs", "locked", "nav.next", "nav.prev", "stateOnReturn" };
    private readonly ProjectDocument _doc;
    public UndoStack Undo { get; }

    /// <summary>Avancement défini dans PowerPoint (mode, afterMs) pour une diapositive ; vaut tant que l'auteur n'a rien réglé.</summary>
    public Func<string, (string Mode, long? AfterMs)>? HostAdvance { get; set; }

    /// <summary>Avancement effectif : réglage de l'auteur, sinon celui de PowerPoint, sinon « au clic ».</summary>
    public (string Mode, JsonNode? AfterMs) Advance(string key)
    {
        var a = _doc.Slides[key]?["advance"] as JsonObject;
        if ((string?)a?["mode"] is { } m) return (m, a!["afterMs"]);
        var h = HostAdvance?.Invoke(key) ?? ("click", null);
        return (h.Mode, h.AfterMs is { } v ? JsonValue.Create(v) : null);
    }

    public SlideSettingsService(ProjectDocument doc) { _doc = doc; Undo = new UndoStack(doc.Root); }

    private static JsonNode? Read(JsonObject slide, string field)
    {
        var parts = field.Split('.');
        JsonNode? n = slide;
        foreach (var p in parts) n = (n as JsonObject)?[p];
        if (n == null) return field switch { "hidden" or "locked" => false, "advance.mode" => "click", _ => null };
        return n;
    }

    private static void Write(JsonObject slide, string field, JsonNode? value)
    {
        var parts = field.Split('.');
        var o = slide;
        for (var i = 0; i < parts.Length - 1; i++) o = (o[parts[i]] as JsonObject) ?? (JsonObject)(o[parts[i]] = new JsonObject());
        if (value == null) o.Remove(parts[^1]); else o[parts[^1]] = value.DeepClone();
        // cohérence du mode d'avancement : « onClick » suit le mode (modèle IF-1)
        if (field == "advance.mode" && value is JsonValue v && v.TryGetValue<string>(out var mode)) o["onClick"] = mode is "click" or "both";
    }

    public FieldValue Get(IReadOnlyList<string> keys, string field)
    {
        var values = keys.Select(k => field switch { "advance.mode" => JsonValue.Create(Advance(k).Mode), "advance.afterMs" => Advance(k).AfterMs, _ => Read(_doc.Slide(k), field) }).ToList();
        var distinct = values.Select(v => v?.ToJsonString() ?? "null").Distinct(StringComparer.Ordinal).ToList();
        return new FieldValue(distinct.Count > 1, distinct.Count == 1 ? values[0]?.DeepClone() : null, distinct);
    }

    /// <summary>Applique une valeur à toute la sélection ; renvoie vrai si quelque chose a changé.</summary>
    public bool Set(IReadOnlyList<string> keys, string field, JsonNode? value)
    {
        var label = "action." + field.Split('.')[0] switch { "titleOverride" => "title", "advance" => field == "advance.afterMs" ? "duration" : "advance", var x => x };
        return Undo.Do(label, _ => { foreach (var k in keys)
            {
                var slide = _doc.Slide(k);
                if (field.StartsWith("advance.", StringComparison.Ordinal) && slide["advance"]?["mode"] == null)
                { var (mode, after) = Advance(k); Write(slide, "advance.mode", mode); if (after != null) Write(slide, "advance.afterMs", after); } // l'héritage devient un réglage explicite
                Write(slide, field, value);
            } });
    }

    /// <summary>Suit la liste des diapositives de l'hôte (N1) ; renvoie les ajouts, suppressions et si l'ordre a changé.</summary>
    public (IReadOnlyList<string> Added, IReadOnlyList<string> Removed, bool Moved) Follow(IReadOnlyList<long> slideIds)
    {
        var before = _doc.Slides.Select(kv => kv.Key).ToList();
        var after = slideIds.Select(ProjectDocument.SlideKey).ToList();
        var added = after.Except(before).ToList();
        var removed = before.Except(after).ToList();
        var moved = !added.Any() && !removed.Any() && !before.SequenceEqual(after);
        if (added.Count > 0 || removed.Count > 0 || moved) _doc.SyncSlideOrder(slideIds);
        return (added, removed, moved);
    }

    public int Count => _doc.Slides.Count;
    public int HiddenCount => _doc.Slides.Count(kv => (bool?)kv.Value?["hidden"] == true);

    /// <summary>Durée estimée : somme des durées d'avance automatique, sinon durée par défaut par diapositive non masquée.</summary>
    public TimeSpan EstimatedDuration(int defaultSecondsPerSlide = 30)
    {
        double ms = 0;
        foreach (var (key, n) in _doc.Slides)
        {
            if ((bool?)n?["hidden"] == true) continue;
            var raw = Advance(key).AfterMs;
            double? after = raw == null ? null : double.Parse(raw.ToJsonString(), CultureInfo.InvariantCulture);
            ms += after ?? defaultSecondsPerSlide * 1000;
        }
        return TimeSpan.FromMilliseconds(ms);
    }

    public static string FormatDuration(TimeSpan d) =>
        d.TotalHours >= 1 ? string.Format(CultureInfo.InvariantCulture, "{0} h {1:00} min", (int)d.TotalHours, d.Minutes)
                          : string.Format(CultureInfo.InvariantCulture, "{0} min {1:00} s", (int)d.TotalMinutes, d.Seconds);
}
