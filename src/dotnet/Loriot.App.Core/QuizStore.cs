using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Xml.Linq;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>
/// Fichiers de quiz (F-064, F-185). Dans un cours : `contents/&lt;id&gt;.quiz.json` et `media/` du dossier de données.
/// Autonome : le dossier choisi par l'auteur joue le même rôle (un dossier `Nom.quiz/`), si bien que les deux se publient pareil.
/// </summary>
public sealed class QuizStore(string contentDir, ContentKind? kind = null)
{
    public ContentKind Kind { get; } = kind ?? ContentKind.Quiz;
    public const int SupportedVersion = 1;
    public string ContentDir { get; } = contentDir;

    public static readonly string[] Images = { ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg" }, Audio = { ".mp3", ".m4a", ".wav" }, Video = { ".mp4" };
    public static string? KindOf(string file) { var e = Path.GetExtension(file).ToLowerInvariant(); return Images.Contains(e) ? "image" : Audio.Contains(e) ? "audio" : Video.Contains(e) ? "video" : null; }

    public JsonObject? Load(string id) => QuizContent.Load(ContentDir, id, Kind);
    public static bool ReadOnly(JsonObject q) => ((int?)q["version"] ?? 1) > SupportedVersion;

    public IReadOnlyList<(string Id, string Title, int Questions)> List()
    {
        var dir = Path.Combine(ContentDir, "contents");
        if (!Directory.Exists(dir)) return Array.Empty<(string, string, int)>();
        return Directory.EnumerateFiles(dir, "*" + Kind.Suffix).OrderBy(x => x, StringComparer.Ordinal)
            .Select(f => QuizContent.Load(ContentDir, Path.GetFileName(f)[..^Kind.Suffix.Length], Kind)).OfType<JsonObject>()
            .Select(q => ((string)q["id"]!, (string?)q["title"] ?? "", (q["items"] as JsonArray)?.Count ?? (q["scenes"] as JsonArray)?.Count ?? (q["pages"] as JsonArray)?.Count ?? ((q["groups"] as JsonArray) ?? new()).OfType<JsonObject>().Sum(g => (g["questions"] as JsonArray)?.Count ?? 0))).ToList();
    }

    public void Save(JsonObject quiz)
    {
        if (Loriot.Project.FormerName.Format(quiz) != Kind.Format || (string?)quiz["id"] is not { Length: > 0 } id) throw new InvalidDataException("quiz : format inattendu");
        if (ReadOnly(quiz)) throw new InvalidOperationException("Quiz d'une version plus récente : lecture seule.");
        var f = QuizContent.FileOf(ContentDir, id, Kind); Directory.CreateDirectory(Path.GetDirectoryName(f)!);
        AtomicFile.Write(f, DeterministicJson.ToBytes(quiz));
    }

    /// <summary>Enregistrement de voix fait dans l'éditeur (WAV), rangé comme un média importé.</summary>
    public string SaveVoice(byte[] wav)
    {
        if (wav.Length < 44 || Encoding.ASCII.GetString(wav, 0, 4) != "RIFF" || Encoding.ASCII.GetString(wav, 8, 4) != "WAVE") throw new InvalidDataException("enregistrement illisible");
        var tmp = Path.Combine(Path.GetTempPath(), "omegia-voix-" + Guid.NewGuid().ToString("N") + ".wav");
        try { File.WriteAllBytes(tmp, wav); return ImportMedia(tmp); } finally { try { File.Delete(tmp); } catch (IOException) { } }
    }

    /// <summary>Son produit par la synthèse vocale.</summary>
    public string SaveSound(byte[] data, string ext)
    {
        if (ext == ".wav") return SaveVoice(data); if (ext != ".m4a" || data.Length < 44) throw new InvalidDataException("son illisible");
        var tmp = Path.Combine(Path.GetTempPath(), "omegia-voix-" + Guid.NewGuid().ToString("N") + ext); try { File.WriteAllBytes(tmp, data); return ImportMedia(tmp); } finally { try { File.Delete(tmp); } catch (IOException) { } }
    }

    /// <summary>Média reçu en mémoire, rangé comme un fichier importé.</summary>
    public string SaveFile(byte[] data, string ext)
    {
        if (data.Length == 0 || KindOf("x" + ext) == null) throw new InvalidDataException("média illisible");
        var tmp = Path.Combine(Path.GetTempPath(), "omegia-media-" + Guid.NewGuid().ToString("N") + ext); try { File.WriteAllBytes(tmp, data); return ImportMedia(tmp); } finally { try { File.Delete(tmp); } catch (IOException) { } }
    }

    /// <summary>Image collée depuis le presse-papiers (capture d'écran), rangée comme un média importé.</summary>
    public string SaveImage(byte[] data)
    {
        var ext = data.Length > 12 && data[0] == 0x89 && data[1] == 0x50 ? ".png" : data.Length > 12 && data[0] == 0xFF && data[1] == 0xD8 ? ".jpg" : throw new InvalidDataException("image illisible");
        var tmp = Path.Combine(Path.GetTempPath(), "omegia-image-" + Guid.NewGuid().ToString("N") + ext);
        try { File.WriteAllBytes(tmp, data); return ImportMedia(tmp); } finally { try { File.Delete(tmp); } catch (IOException) { } }
    }

    /// <summary>Copie un média dans le projet sous un nom tiré de son contenu ; renvoie sa référence.</summary>
    public string ImportMedia(string file)
    {
        if (KindOf(file) == null) throw new InvalidDataException("type de fichier non pris en charge : " + Path.GetExtension(file));
        var data = File.ReadAllBytes(file); var name = "q" + System.Convert.ToHexString(SHA256.HashData(data))[..16].ToLowerInvariant() + Path.GetExtension(file).ToLowerInvariant();
        var dir = Path.Combine(ContentDir, "media"); Directory.CreateDirectory(dir);
        var to = Path.Combine(dir, name); if (!File.Exists(to)) AtomicFile.Write(to, data);
        return "media/" + name;
    }

    // ------------------------------------------------------------------ personnages (F-091) : fichier autonome, photos comprises
    public const string CastFormat = "omegia.character";
    public void ExportCast(string file, JsonObject cast)
    {
        var media = new JsonObject(); foreach (var r in QuizContent.MediaRefs(cast).Distinct(StringComparer.Ordinal)) if (QuizContent.MediaFile(ContentDir, r) is { } f) media[r] = System.Convert.ToBase64String(File.ReadAllBytes(f));
        AtomicFile.Write(file, DeterministicJson.ToBytes(new JsonObject { ["format"] = CastFormat, ["version"] = 1, ["cast"] = cast.DeepClone(), ["media"] = media }));
    }
    private string Restore(string name, byte[] data)
    {
        var ext = Path.GetExtension(name).ToLowerInvariant(); if (!Images.Contains(ext) || data.Length == 0) throw new InvalidDataException("image illisible");
        var tmp = Path.Combine(Path.GetTempPath(), "omegia-image-" + Guid.NewGuid().ToString("N") + ext); try { File.WriteAllBytes(tmp, data); return ImportMedia(tmp); } finally { try { File.Delete(tmp); } catch (IOException) { } }
    }
    public JsonObject? ImportCast(string file)
    {
        try
        {
            if (new FileInfo(file).Length > 200_000_000 || JsonNode.Parse(File.ReadAllText(file)) is not JsonObject o || Loriot.Project.FormerName.Format(o) != CastFormat || o["cast"] is not JsonObject cast) return null;
            var map = new Dictionary<string, string>(StringComparer.Ordinal); foreach (var (r, d) in (o["media"] as JsonObject) ?? new()) map[r] = Restore(r, System.Convert.FromBase64String((string?)d ?? ""));
            var c = (JsonObject)cast.DeepClone(); if (c["photos"] is JsonObject p) foreach (var k in p.Select(x => x.Key).ToList()) if (p[k] is JsonObject m && (string?)m["ref"] is { } r && map.TryGetValue(r, out var n)) m["ref"] = n; else p.Remove(k);
            return c;
        }
        catch (Exception e) when (e is System.Text.Json.JsonException or FormatException or InvalidDataException or InvalidOperationException) { return null; }
    }

    /// <summary>Copie un quiz d'un autre projet (avec ses médias) sous un nouvel identifiant.</summary>
    public JsonObject CopyFrom(QuizStore other, string id)
    {
        var q = (JsonObject)(other.Load(id) ?? throw new FileNotFoundException(id)).DeepClone(); q["id"] = NewId();
        foreach (var r in QuizContent.MediaRefs(q).Distinct(StringComparer.Ordinal))
            if (QuizContent.MediaFile(other.ContentDir, r) is { } src) { var to = Path.Combine(ContentDir, r); Directory.CreateDirectory(Path.GetDirectoryName(to)!); if (!File.Exists(to)) AtomicFile.Write(to, File.ReadAllBytes(src)); }
        return q;
    }

    public static string NewId() => "q" + System.Convert.ToHexString(RandomNumberGenerator.GetBytes(5)).ToLowerInvariant();
}

/// <summary>Thème de quiz (F-084) : couleurs seulement, contrôlées à la lecture ; fichier `.theme.json` échangeable entre postes.</summary>
public static class QuizTheme
{
    public const string Format = "omegia.quiz-theme";
    private static readonly System.Text.RegularExpressions.Regex Hex = new("^#[0-9A-Fa-f]{6}$");
    public static JsonObject Clean(JsonObject? t)
    {
        var o = new JsonObject();
        foreach (var k in new[] { "accent", "background" }) if (t?[k] is JsonValue v && v.TryGetValue<string>(out var c) && Hex.IsMatch(c)) o[k] = c;
        if (t?["font"] is JsonValue f && f.TryGetValue<string>(out var n) && n.Length is > 0 and < 60) o["font"] = n;
        return o;
    }
    public static void Save(string file, JsonObject theme) => AtomicFile.Write(file, DeterministicJson.ToBytes(new JsonObject { ["format"] = Format, ["version"] = 1, ["theme"] = Clean(theme) }));
    public static JsonObject? Load(string file)
    {
        try { return File.Exists(file) && JsonNode.Parse(File.ReadAllText(file)) is JsonObject o && Loriot.Project.FormerName.Format(o) == Format ? Clean(o["theme"] as JsonObject) : null; }
        catch (System.Text.Json.JsonException) { return null; }
    }
    /// <summary>Accent 1 et fond clair (ou sombre) du thème de la présentation convertie ; null si la conversion n'a pas eu lieu.</summary>
    public static JsonObject? FromPresentation(JsonObject? model)
    {
        if (model?["theme"]?["colors"] is not JsonObject c) return null;
        string? Of(string k) => (string?)c[k] is { Length: >= 6 } s ? "#" + s[..6].ToUpperInvariant() : null;
        var t = Clean(new JsonObject { ["accent"] = Of("accent1"), ["background"] = Of("lt1") ?? Of("bg1") }); return t.Count == 0 ? null : t;
    }
}

/// <summary>Lecture directe d'un tableau (F-078) : CSV (UTF-8, UTF-16 ou Windows-1252) ou première feuille d'un classeur OOXML.</summary>
public static class TableReader
{
    /// <summary>Texte brut d'un CSV, encodage deviné : marque d'ordre, UTF-8 strict, sinon Windows-1252.</summary>
    public static string ReadText(byte[] b)
    {
        if (b.Length >= 2 && b[0] == 0xFF && b[1] == 0xFE) return Encoding.Unicode.GetString(b, 2, b.Length - 2);
        if (b.Length >= 2 && b[0] == 0xFE && b[1] == 0xFF) return Encoding.BigEndianUnicode.GetString(b, 2, b.Length - 2);
        try { return new UTF8Encoding(false, true).GetString(b).TrimStart('\uFEFF'); }
        catch (DecoderFallbackException) { Encoding.RegisterProvider(CodePagesEncodingProvider.Instance); return Encoding.GetEncoding(1252).GetString(b); }
    }

    public static List<string[]> ReadWorkbook(string file)
    {
        using var zip = ZipFile.OpenRead(file);
        XDocument? Xml(string n) { var e = zip.GetEntry(n); if (e == null || e.Length > 64L * 1024 * 1024) return null; using var s = e.Open(); return XDocument.Load(s); }
        XNamespace m = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", p = "http://schemas.openxmlformats.org/package/2006/relationships";
        var wb = Xml("xl/workbook.xml") ?? throw new InvalidDataException("classeur illisible");
        var rid = (string?)wb.Descendants(m + "sheet").FirstOrDefault()?.Attribute(r + "id");
        var target = (string?)Xml("xl/_rels/workbook.xml.rels")?.Descendants(p + "Relationship").FirstOrDefault(x => (string?)x.Attribute("Id") == rid)?.Attribute("Target") ?? "worksheets/sheet1.xml";
        var sheet = Xml(target.StartsWith('/') ? target[1..] : "xl/" + target) ?? throw new InvalidDataException("feuille illisible");
        static string Text(XElement si, XNamespace ns) => string.Concat(si.Descendants(ns + "t").Where(t => t.Parent?.Name != ns + "rPh").Select(t => t.Value));
        var shared = Xml("xl/sharedStrings.xml")?.Root!.Elements(m + "si").Select(x => Text(x, m)).ToList() ?? new();
        var rows = new List<string[]>();
        foreach (var row in sheet.Descendants(m + "row"))
        {
            var n = (int?)row.Attribute("r") ?? rows.Count + 1; if (n > 100_000) break;
            while (rows.Count < n) rows.Add(Array.Empty<string>());
            var cells = new List<string>();
            foreach (var c in row.Elements(m + "c"))
            {
                var col = 0; foreach (var ch in ((string?)c.Attribute("r") ?? "").TakeWhile(char.IsLetter)) col = col * 26 + char.ToUpperInvariant(ch) - 'A' + 1;
                if (col == 0) col = cells.Count + 1; if (col > 1000) continue;
                while (cells.Count < col) cells.Add("");
                var v = (string?)c.Element(m + "v") ?? "";
                cells[col - 1] = (string?)c.Attribute("t") switch { "s" => int.TryParse(v, out var i) && i < shared.Count ? shared[i] : "", "inlineStr" => Text(c, m), "b" => v == "1" ? "Vrai" : "Faux", _ => v };
            }
            rows[n - 1] = cells.ToArray();
        }
        return rows;
    }
}
