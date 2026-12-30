using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loriot.Project;

namespace Loriot.Publish.Module;

/// <summary>Habillage du lecteur (F-136) : ce que le module en reçoit, avec le logo et les couleurs du thème PowerPoint à jour.</summary>
public static class LookContent
{
    private static readonly Regex Hex = new("^#[0-9A-Fa-f]{6}$");
    /// <summary>Couleurs et police du thème de la présentation convertie, pour le thème « Présentation » (F-201) ; null si elles sont inconnues.</summary>
    public static JsonObject? Deck(JsonObject? model)
    {
        if (model?["theme"]?["colors"] is not JsonObject c) return null; var o = new JsonObject();
        foreach (var (to, from) in new[] { ("frame", new[] { "lt2", "bg2" }), ("panel", new[] { "lt1", "bg1" }), ("text", new[] { "dk1", "tx1" }), ("accent", new[] { "accent1" }) })
            foreach (var k in from) if ((string?)c[k] is { Length: >= 6 } s && Hex.IsMatch("#" + s[..6])) { o[to] = "#" + s[..6].ToUpperInvariant(); break; }
        if ((string?)model["theme"]?["fonts"]?["minor"]?["latin"] is { Length: > 0 and < 60 } f) o["font"] = f; return o.Count == 0 ? null : o;
    }

    /// <summary>Copie sûre d'un habillage (fichier importé, version ultérieure) : champs inconnus et valeurs étrangères écartés.</summary>
    public static JsonObject Clean(JsonObject? k)
    {
        var o = new JsonObject { ["version"] = 1, ["base"] = Str(k, "base") is "ardoise" or "garance" or "deck" or "nuit" or "lagon" or "foret" or "prune" or "corail" or "encre" or "contraste" ? Str(k, "base") : "atelier" };
        if (k?["colors"] is JsonObject c) { var l = new JsonObject(); foreach (var n in new[] { "frame", "frame2", "panel", "text", "text2", "accent", "bar" }) if (Str(c, n) is { } v && Hex.IsMatch(v)) l[n] = v; if (l.Count > 0) o["colors"] = l; }
        if (Num(k, "radius") is { } r) o["radius"] = (int)Math.Clamp(r, 0, 24); if (Str(k, "font") is "default" or "deck" or "system" or "serif") o["font"] = Str(k, "font"); if (Id(Str(k, "layout"))) o["layout"] = Str(k, "layout");
        var ls = new JsonArray(); foreach (var x in ((k?["layouts"] as JsonArray) ?? new()).OfType<JsonObject>().Take(20))
        {
            if (!Id(Str(x, "id"))) continue; var y = new JsonObject { ["id"] = Str(x, "id"), ["title"] = Yes(x, "title"), ["counter"] = Yes(x, "counter"), ["outline"] = Str(x, "outline") is "left" or "right" or "top" or "bottom" or "none" ? Str(x, "outline") : "drawer", ["progress"] = Str(x, "progress") is "slide" or "course" or "none" ? Str(x, "progress") : "both" };
            if (Str(x, "name") is { Length: > 0 and < 60 } n) y["name"] = n; if (x["cam"] is JsonObject m) y["cam"] = new JsonObject { ["layout"] = Str(m, "layout") == "corner" ? "corner" : "side", ["size"] = (int)Math.Clamp(Num(m, "size") ?? 30, 12, 50) };
            var h = ((x["hide"] as JsonArray) ?? new()).Select(v => v is JsonValue j && j.TryGetValue<string>(out var s) ? s : "").Where(s => s is "play" or "replay" or "sound" or "speed" or "fullscreen").Distinct().ToList(); if (h.Count > 0) y["hide"] = new JsonArray(h.Select(s => (JsonNode)s).ToArray());
            // Sommaire et commandes (F-203, F-204) : absents tant que l'auteur n'y touche pas.
            Keep(x, y, "side", "right"); Keep(x, y, "thumbs", "none", "small", "large"); Keep(x, y, "bar", "top", "float"); Keep(x, y, "align", "center", "end"); if (Num(x, "width") is { } w) y["width"] = (int)Math.Clamp(w, 200, 460); foreach (var f in new[] { "shut", "sum", "fade", "sides", "names", "line", "time" }) On(x, y, f);
            var bare = ((x["bare"] as JsonArray) ?? new()).Select(v => v is JsonValue j && j.TryGetValue<string>(out var s) ? s : "").Where(s => s is "num" or "seen" or "find").Distinct().ToList(); if (bare.Count > 0) y["bare"] = new JsonArray(bare.Select(s => (JsonNode)s).ToArray()); ls.Add(y);
        }
        if (ls.Count > 0) o["layouts"] = ls; Enrich(k, o); return o;
    }
    /// <summary>Fond, cadre, boutons, liens, écrans de début et de fin (F-202).</summary>
    private static void Enrich(JsonObject? k, JsonObject o)
    {
        if (k == null) return; Keep(k, o, "motif", "dots", "grid", "lines", "check"); Keep(k, o, "buttons", "solid", "plain"); Keep(k, o, "titleAt", "center"); On(k, o, "large"); if (Num(k, "angle") is { } a) o["angle"] = (int)Math.Clamp(a, 0, 360); if (Num(k, "scale") is { } z) o["scale"] = (int)Math.Clamp(z, 80, 140);
        if (k["stage"] is JsonObject s) { var x = new JsonObject(); if (Num(s, "margin") is { } m) x["margin"] = (int)Math.Clamp(m, 0, 80); if (Num(s, "radius") is { } r) x["radius"] = (int)Math.Clamp(r, 0, 40); On(s, x, "shadow"); On(s, x, "border"); if (x.Count > 0) o["stage"] = x; }
        var links = new JsonArray(); foreach (var x in ((k["links"] as JsonArray) ?? new()).OfType<JsonObject>()) if (links.Count < 5 && Str(x, "label")?.Trim() is { Length: > 0 and <= 60 } n && Link(Str(x, "url")) is { } u) links.Add(new JsonObject { ["label"] = n, ["url"] = u }); if (links.Count > 0) o["links"] = links;
        if (k["cover"] is JsonObject c) { var x = new JsonObject(); if (Text(c) is { } t) x["text"] = t; On(c, x, "count"); o["cover"] = x; }
        if (k["end"] is JsonObject e) { var x = new JsonObject(); if (Text(e) is { } t) x["text"] = t; x["again"] = Yes(e, "again"); o["end"] = x; }
    }
    /// <summary>Réglages d'une image (logo, fond) ajoutés à sa référence ; communs au projet, au fichier exporté et au module.</summary>
    public static JsonObject Image(string kind, JsonObject g, JsonObject to)
    {
        if (kind == "logo") { Keep(g, to, "at", "end", "outline", "bar"); if (Num(g, "size") is { } z) to["size"] = (int)Math.Clamp(z, 20, 96); } else { Keep(g, to, "fit", "tile"); if (Num(g, "veil") is { } v) to["veil"] = (int)Math.Clamp(v, 0, 95); } return to;
    }
    private static string? Text(JsonObject o) => Str(o, "text")?.Trim() is { Length: > 0 } t ? t.Length > 600 ? t[..600] : t : null;
    private static string? Link(string? u) => Uri.TryCreate(u?.Trim(), UriKind.Absolute, out var a) && (a.Scheme is "https" or "http" or "mailto") ? u!.Trim() : null;
    private static void Keep(JsonObject from, JsonObject to, string k, params string[] of) { if (Str(from, k) is { } s && of.Contains(s)) to[k] = s; }
    private static void On(JsonObject from, JsonObject to, string k) { if (from[k] is JsonValue v && v.TryGetValue<bool>(out var b) && b) to[k] = true; }
    private static string? Str(JsonObject? o, string k) => o?[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
    private static double? Num(JsonObject? o, string k) => o?[k] is JsonValue v && v.TryGetValue<double>(out var d) && double.IsFinite(d) ? d : null;
    private static bool Yes(JsonObject o, string k) => o[k] is not JsonValue v || !v.TryGetValue<bool>(out var b) || b;
    private static bool Id(string? s) => s != null && Regex.IsMatch(s, "^[A-Za-z0-9_-]{1,40}$");

    /// <summary>Habillage lu par le lecteur ; null si l'auteur n'en a pas choisi.</summary>
    internal static JsonObject? Config(ProjectDocument p, string? contentDir, JsonObject? deck, SortedDictionary<string, byte[]> files, List<string> notes)
    {
        if (p.Course["look"] is not JsonObject k) return null; var o = Clean(k); if (deck != null) o["deck"] = deck.DeepClone();
        if (k["logo"] is JsonObject g && Str(g, "ref") is { } r)
        {
            if (contentDir == null || QuizContent.MediaFile(contentDir, r) is not { } f) notes.Add("mediaIntrouvable:" + r);
            else { files[r] = File.ReadAllBytes(f); var l = new JsonObject { ["src"] = r, ["alt"] = Str(g, "alt") ?? "" }; if (Str(g, "link") is { } u && Uri.TryCreate(u, UriKind.Absolute, out var a) && a.Scheme is "https" or "http") l["link"] = u; o["logo"] = Image("logo", g, l); }
        }
        if (k["backdrop"] is JsonObject b && Str(b, "ref") is { } br)
        {
            if (contentDir == null || QuizContent.MediaFile(contentDir, br) is not { } f) notes.Add("mediaIntrouvable:" + br); else { files[br] = File.ReadAllBytes(f); o["backdrop"] = Image("backdrop", b, new JsonObject { ["src"] = br }); }
        }
        return o;
    }
}
