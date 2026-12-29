using System.Text.Json.Nodes;
using Loriot.Project;

namespace Loriot.Publish.Checks;

/// <summary>Parcours scénarisé qui ne peut plus se suivre : départ libre, diapositive supprimée ou jamais atteinte, sortie sans suite, aucune fin.</summary>
public static class ScenarioCheck
{
    private static IEnumerable<JsonObject> L(JsonNode? a) => ((a as JsonArray) ?? new()).OfType<JsonObject>();
    public static void Run(ProjectDocument project, IReadOnlyList<JsonObject> slides, Action<string, string?> add)
    {
        if (project.Course["scenario"] is not JsonObject f || (bool?)f["on"] != true) return; var keys = slides.Select(s => (string?)s["key"] ?? "").ToHashSet(StringComparer.Ordinal);
        var by = new Dictionary<string, JsonObject>(StringComparer.Ordinal); foreach (var n in L(f["nodes"])) by[(string?)n["id"] ?? ""] = n; var links = L(f["links"]).ToList();
        string Kind(JsonObject n) => (string?)n["kind"] ?? ""; string? Key(JsonObject n) => Kind(n) == "slide" ? (string?)n["slide"] : null;
        List<string> Ports(JsonObject n) => Kind(n) switch { "slide" => (string?)project.Slides[Key(n) ?? ""]?["content"]?["kind"] is "quiz" or "dialogue" || project.Slides[Key(n) ?? ""]?["content"]?["quiz"] != null ? new() { "pass" } : new() { "next" }, "cond" => new() { "yes", "no" }, "ask" => L(n["options"]).Select(o => (string?)o["id"] ?? "").ToList(), "random" => Enumerable.Range(1, Math.Clamp((int?)n["n"] ?? 2, 2, 6)).Select(i => i.ToString(System.Globalization.CultureInfo.InvariantCulture)).ToList(), "end" or "note" => new(), _ => new() { "next" } };
        IEnumerable<JsonObject> After(JsonObject n) => links.Where(l => (string?)l["from"] == (string?)n["id"]).Select(l => by.GetValueOrDefault((string?)l["to"] ?? "")).OfType<JsonObject>();
        var start = by.Values.FirstOrDefault(n => Kind(n) == "start"); if (start == null || !After(start).Any()) { add("pathStart", null); return; }
        var jumps = Jumps(project, slides).ToLookup(j => j.From, j => j.To); var met = new HashSet<JsonObject> { start }; var q = new Queue<JsonObject>(); q.Enqueue(start);
        while (q.Count > 0) { var n = q.Dequeue(); var far = Key(n) is { } k ? jumps[k].Select(t => by.Values.FirstOrDefault(x => Key(x) == t)).OfType<JsonObject>() : Enumerable.Empty<JsonObject>(); foreach (var m in After(n).Concat(far).ToList()) if (met.Add(m)) q.Enqueue(m); }
        if (!met.Any(n => Kind(n) == "end")) add("pathEnd", null);
        foreach (var n in by.Values)
        {
            if (Key(n) is { } k && !keys.Contains(k)) { add("pathGone", null); continue; }
            if (!met.Contains(n)) { if (Key(n) is { } s) add("pathLost", s); continue; }
            if (Key(n) is { } j && jumps[j].Any()) continue; if (Ports(n).Any(p => !links.Any(l => (string?)l["from"] == (string?)n["id"] && ((string?)l["port"] == p || Kind(n) == "slide" && (string?)l["port"] is "next" or "pass") && by.ContainsKey((string?)l["to"] ?? "")))) add("pathOpen", Key(n));
        }
    }

    /// <summary>Passages d'une diapositive à une autre posés dans PowerPoint (liens, actions) ou par une règle.</summary>
    public static IReadOnlyList<(string From, string To)> Jumps(ProjectDocument project, IEnumerable<JsonObject> slides)
    {
        var r = new HashSet<(string, string)>(); void Dig(string from, JsonNode? n) { if (n is JsonArray a) { foreach (var x in a) Dig(from, x); return; } if (n is not JsonObject o) return; if (o["kind"] is JsonValue v && v.TryGetValue<string>(out var kind) && kind == "slide" && o["slide"] is JsonValue t && t.TryGetValue<string>(out var to) && to != from) r.Add((from, to)); foreach (var (_, x) in o) Dig(from, x); }
        foreach (var s in slides) Dig((string?)s["key"] ?? "", s["layers"]);
        if (project.Course["logic"] is JsonObject g && (bool?)g["on"] == true) foreach (var x in L(g["rules"])) if ((string?)x["slide"] is { } from) foreach (var a in L(x["do"]).Concat(L(x["else"]))) if ((string?)a["do"] == "go" && (string?)a["to"] is { } to && to is not ("next" or "prev" or "end") && to != from) r.Add((from, to));
        return r.ToList();
    }
}
