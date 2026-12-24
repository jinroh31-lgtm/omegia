using System.Text.Json.Nodes;
using Loriot.Project;

namespace Loriot.Publish.Checks;

/// <summary>Règles « variables et conditions » (F-200) qui ne peuvent plus fonctionner : objet, diapositive ou variable absents.</summary>
public static class LogicCheck
{
    public static void Run(ProjectDocument project, List<JsonObject> slides, IReadOnlySet<string> keys, Action<string, string?, int> add)
    {
        if (project.Course["logic"] is not JsonObject f || (bool?)f["on"] != true) return; static IEnumerable<JsonObject> L(JsonNode? a) => ((a as JsonArray) ?? new()).OfType<JsonObject>();
        var vars = L(f["vars"]).Select(v => (string?)v["id"]).ToHashSet(StringComparer.Ordinal); var ids = slides.SelectMany(s => Module.ModulePublisher.Nodes(s["layers"])).Select(n => (string?)n["id"]).ToHashSet(StringComparer.Ordinal); var n = 0;
        foreach (var r in L(f["rules"]))
        {
            n++; var on = (string?)r["on"]; var at = on == "change" ? null : (string?)r["slide"]; if (at != null && !keys.Contains(at)) { add("logicSlide", null, n); continue; }
            var acts = L(r["do"]).Concat(L(r["else"])).ToList(); var objs = acts.Select(a => (string?)a["obj"]).OfType<string>().ToList(); if (on is "click" or "hover") objs.Add((string?)r["obj"] ?? "");
            var go = acts.Where(a => (string?)a["do"] == "go").Select(a => (string?)a["to"] ?? "").Where(t => t is not ("next" or "prev" or "end")).ToList(); var need = acts.Select(a => (string?)a["v"]).OfType<string>().ToList(); if (on == "change") need.Add((string?)r["v"] ?? "");
            foreach (var c in L(r["if"])) { var v = (string?)c["v"] ?? ""; if (v.StartsWith("seen:", StringComparison.Ordinal) || v.StartsWith("quiz:", StringComparison.Ordinal)) go.Add(v[5..]); else need.Add(v); }
            if (acts.Count == 0 || objs.Contains("") || need.Any(v => !vars.Contains(v))) add("logicVar", at, n); if (objs.Any(o => o.Length > 0 && !ids.Contains(o))) add("logicObject", at, n); if (go.Any(t => !keys.Contains(t))) add("logicSlide", at, n);
        }
    }
}
