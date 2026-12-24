using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Loriot.Project;

namespace Loriot.Publish.Module;

/// <summary>
/// Protection de la sortie (F-144) : mot de passe, dates, domaines. Avec un mot de passe, tout le contenu est chiffré
/// (AES-256-CBC puis HMAC-SHA-256, clés tirées du mot de passe par PBKDF2) ; dates et domaines sont des vérifications faites
/// par le navigateur, donc contournables : l'interface le dit à l'auteur. Le mot de passe n'est jamais enregistré.
/// </summary>
public static class Protection
{
    public const int Iterations = 600_000;
    private static readonly string[] Positions = { "tl", "tr", "bl", "br", "c" };
    public static JsonObject? Of(ProjectDocument p) => p.Course["protect"] as JsonObject;
    public static bool HasPassword(ProjectDocument p) => Of(p)?["password"] is JsonObject;

    /// <summary>Même texte, même clé, quel que soit le clavier (accents composés ou non).</summary>
    public static byte[] Derive(string password, byte[] salt, int iterations) => Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password.Normalize(NormalizationForm.FormC)), salt, iterations, HashAlgorithmName.SHA256, 32);
    public static void SetPassword(ProjectDocument p, string? password)
    {
        var o = Of(p); if (o == null) p.Course["protect"] = o = new JsonObject();
        if (string.IsNullOrEmpty(password)) o.Remove("password"); else { var salt = RandomNumberGenerator.GetBytes(16); o["password"] = new JsonObject { ["salt"] = Convert.ToBase64String(salt), ["iterations"] = Iterations, ["key"] = Convert.ToBase64String(Derive(password, salt, Iterations)) }; }
        if (o.Count == 0) p.Course.Remove("protect");
    }

    /// <summary>« https://www.exemple.fr/cours » → « exemple.fr » ; null si ce n'est pas un nom de domaine.</summary>
    public static string? Domain(string text)
    {
        var t = text.Trim().ToLowerInvariant(); var i = t.IndexOf("://", StringComparison.Ordinal); if (i >= 0) t = t[(i + 3)..]; t = t.Split('/', '?', '#')[0].Split(':')[0].TrimEnd('.'); if (t.StartsWith("*.", StringComparison.Ordinal)) t = t[2..]; if (t.StartsWith("www.", StringComparison.Ordinal)) t = t[4..];
        try { t = new IdnMapping().GetAscii(t); } catch (ArgumentException) { return null; } return System.Text.RegularExpressions.Regex.IsMatch(t, @"^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$") ? t : null;
    }

    /// <summary>Filigrane lu par le lecteur ; null si aucun, ou si l'image manque.</summary>
    internal static JsonObject? Mark(ProjectDocument p, string? contentDir, SortedDictionary<string, byte[]> files, List<string> notes)
    {
        if (Of(p)?["mark"] is not JsonObject m || (string?)m["ref"] is not { } r) return null; if (contentDir == null || QuizContent.MediaFile(contentDir, r) is not { } f) { notes.Add("mediaIntrouvable:" + r); return null; }
        files[r] = File.ReadAllBytes(f); var o = new JsonObject { ["src"] = r, ["pos"] = Positions.Contains((string?)m["pos"]) ? (string?)m["pos"] : "br", ["opacity"] = Math.Clamp((int?)m["opacity"] ?? 60, 5, 100), ["alt"] = (string?)m["alt"] ?? "" };
        if ((string?)m["link"] is { } l && Uri.TryCreate(l, UriKind.Absolute, out var u) && u.Scheme is "https" or "http") o["link"] = l; return o;
    }

    /// <summary>Verrouille les fichiers assemblés ; faux si le projet ne demande rien.</summary>
    internal static bool Apply(SortedDictionary<string, byte[]> files, ProjectDocument p, string lang)
    {
        var o = Of(p); var pw = o?["password"] as JsonObject; var domains = ((o?["domains"] as JsonArray) ?? new()).Select(x => (string?)x).OfType<string>().ToList();
        if (o == null || (pw == null && o["from"] == null && o["until"] == null && domains.Count == 0)) return false;
        var l = new JsonObject { ["format"] = "omegia.lock", ["version"] = 1, ["lang"] = lang }; foreach (var k in new[] { "from", "until" }) if ((string?)o[k] is { Length: > 0 } d) l[k] = d; if (domains.Count > 0) l["domains"] = new JsonArray(domains.Select(x => (JsonNode)x).ToArray());
        if (pw != null)
        {
            var master = Convert.FromBase64String((string)pw["key"]!); byte[] enc = HMACSHA256.HashData(master, "chiffrement"u8), mac = HMACSHA256.HashData(master, "controle"u8);
            var map = new JsonObject(); foreach (var a in files.Keys.Where(k => k.StartsWith("a11y", StringComparison.Ordinal)).ToList()) files.Remove(a);   // rapport de l'auteur : il cite les titres
            foreach (var path in files.Keys.Where(k => k.StartsWith("m/", StringComparison.Ordinal) || k.StartsWith("media/", StringComparison.Ordinal) || k.StartsWith("files/", StringComparison.Ordinal)).ToList())
            {
                var id = Convert.ToHexString(HMACSHA256.HashData(mac, Encoding.UTF8.GetBytes(path)))[..20].ToLowerInvariant(); map[path] = new JsonArray(id, Mime(path)); files[$"data/x/{id}.js"] = Wrap("x/" + id, path, files[path], enc, mac); files.Remove(path);
            }
            foreach (var path in files.Keys.Where(k => k.StartsWith("data/", StringComparison.Ordinal) && !k.StartsWith("data/x/", StringComparison.Ordinal)).ToList()) { var (key, json) = Raw(files[path]); files[path] = Wrap(key, path, Encoding.UTF8.GetBytes(json), enc, mac); }
            files["data/vault.js"] = Wrap("vault", "vault", Encoding.UTF8.GetBytes(DeterministicJson.ToText(map)), enc, mac);
            l["password"] = new JsonObject { ["salt"] = (string?)pw["salt"], ["iterations"] = (int?)pw["iterations"], ["check"] = Convert.ToBase64String(HMACSHA256.HashData(mac, "eapsilon"u8 /* étiquette de calcul, jamais affichée : la changer rendrait faux les mots de passe déjà enregistrés */)[..16]) };
        }
        files["data/lock.js"] = ModulePublisher.Put("lock", l); return true;
    }

    private static (string Key, string Json) Raw(byte[] file) { var t = Encoding.UTF8.GetString(file).Trim(); var a = JsonNode.Parse("[" + t["LRT.put(".Length..^2] + "]")!.AsArray(); return ((string)a[0]!, (string)a[1]!); }

    /// <summary>Vecteur tiré du contenu : un fichier inchangé reste identique d'une publication à l'autre (publication incrémentale).</summary>
    private static byte[] Wrap(string key, string path, byte[] clear, byte[] enc, byte[] mac)
    {
        var iv = HMACSHA256.HashData(mac, Encoding.UTF8.GetBytes(path + "\n").Concat(clear).ToArray())[..16]; using var aes = Aes.Create(); aes.Key = enc; var body = iv.Concat(aes.EncryptCbc(clear, iv)).ToArray(); var tag = HMACSHA256.HashData(mac, body);
        return Encoding.ASCII.GetBytes($"LRT.put(\"{key}\",\"{{\\\"$x\\\":\\\"{Convert.ToBase64String(body.Concat(tag).ToArray())}\\\"}}\");\n");
    }

    private static string Mime(string p) => Path.GetExtension(p).ToLowerInvariant() switch
    {
        ".png" => "image/png", ".jpg" or ".jpeg" => "image/jpeg", ".gif" => "image/gif", ".svg" => "image/svg+xml", ".webp" => "image/webp", ".bmp" => "image/bmp", ".mp4" or ".m4v" => "video/mp4", ".webm" => "video/webm", ".mp3" => "audio/mpeg", ".m4a" or ".aac" => "audio/mp4", ".wav" => "audio/wav", ".ogg" => "audio/ogg", ".pdf" => "application/pdf", ".vtt" => "text/vtt", ".txt" => "text/plain", _ => "application/octet-stream",
    };
}
