using System.Text.Json.Nodes;
using Loriot.Project;

namespace Loriot.App;

/// <summary>
/// Projet vidéo (F-111) : un dossier par capture, hors dossier de la présentation (les captures pèsent lourd). Chaque piste s'écrit
/// au fur et à mesure dans `media/&lt;piste&gt;.part`, avec son journal d'index : une panne ne perd que la dernière seconde (F-195).
/// </summary>
public sealed class VideoStore
{
    public const string Format = "omegia.video", FileName = "montage.video.json";
    public static readonly string[] Tracks = { "screen", "cam", "mic", "sys" }, Outputs = { "export", "slide", "voice" };
    public string Dir { get; }
    public string Media => Path.Combine(Dir, "media");
    public string ProjectFile => Path.Combine(Dir, FileName);
    public VideoStore(string dir) => Dir = dir;

    public static VideoStore New(string root, DateTime now)
    {
        var name = "Capture " + now.ToString("yyyy-MM-dd HH'h'mm", System.Globalization.CultureInfo.InvariantCulture); var d = Path.Combine(root, name); for (var i = 2; Directory.Exists(d); i++) d = Path.Combine(root, name + " (" + i + ")");
        Directory.CreateDirectory(Path.Combine(d, "media")); return new VideoStore(d);
    }
    private string Part(string k, string ext = ".part") => Tracks.Contains(k) || Outputs.Contains(k) ? Path.Combine(Media, k + ext) : throw new InvalidDataException("piste inconnue");

    public void Append(string k, byte[] data, string log)
    {
        Directory.CreateDirectory(Media); var p = Part(k); SafeFile.Retry(() => { using var s = new FileStream(p, FileMode.Append, FileAccess.Write, FileShare.Read); s.Write(data); }); if (Tracks.Contains(k)) SafeFile.Retry(() => File.AppendAllText(Part(k, ".log"), log));
    }
    /// <summary>En-tête puis données ; `size` : octets à garder (capture interrompue). Rend le chemin du fichier fini.</summary>
    public string Finish(string k, byte[] head, long? size = null, string? to = null)
    {
        var part = Part(k); var len = new FileInfo(part).Length; if (head.Length < 32 || size > len) throw new InvalidDataException("vidéo incomplète");
        var file = to ?? Path.Combine(Media, k == "slide" ? "diapositive.mp4" : $"{k}-{DateTime.UtcNow.Ticks:x}{(k is "mic" or "sys" or "voice" ? ".m4a" : ".mp4")}"); var tmp = file + ".tmp";
        try
        {
            using (var o = new FileStream(tmp, FileMode.Create)) { o.Write(head); using var i = SafeFile.Retry(() => new FileStream(part, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)); if (size is { } n) { var buf = new byte[1 << 20]; while (n > 0) { var r = i.Read(buf, 0, (int)Math.Min(buf.Length, n)); if (r <= 0) break; o.Write(buf, 0, r); n -= r; } } else i.CopyTo(o, 1 << 20); }
            SafeFile.Move(tmp, file);   // l'antivirus ouvre une vidéo dès qu'elle paraît : un refus passager n'arrête pas la prise
        }
        catch { try { File.Delete(tmp); } catch (IOException) { } catch (UnauthorizedAccessException) { } throw; }
        Drop(new[] { k }); return file;
    }
    public static string Ref(string file) => "media/" + Path.GetFileName(file);
    public void Drop(IEnumerable<string> tracks) { foreach (var k in tracks) foreach (var e in new[] { ".part", ".log" }) try { File.Delete(Part(k, e)); } catch (IOException) { } catch (UnauthorizedAccessException) { } }

    /// <summary>Types acceptés : image, video (MP4), film (vidéo ou image plein écran), audio, any (les trois).</summary>
    public static string[] Extensions(string kind) => kind switch { "image" => Pictures, "video" => new[] { ".mp4" }, "film" => new[] { ".mp4" }.Concat(Pictures).ToArray(), "audio" => Sounds, "any" => new[] { ".mp4" }.Concat(Pictures).Concat(Sounds).ToArray(), _ => throw new InvalidDataException("type inconnu") };
    private static readonly string[] Sounds = { ".mp3", ".m4a", ".wav" };
    private static readonly string[] Pictures = { ".png", ".jpg", ".jpeg", ".webp", ".gif" };
    /// <summary>Copie un fichier choisi par l'auteur dans le projet ; un contenu déjà présent n'est pas copié deux fois.</summary>
    public string Import(string file, string kind)
    {
        var ext = Path.GetExtension(file).ToLowerInvariant(); if (!Extensions(kind).Contains(ext)) throw new InvalidDataException("type de fichier non pris en charge"); string hash; using (var s = File.OpenRead(file)) hash = System.Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(s))[..16].ToLowerInvariant();
        Directory.CreateDirectory(Media); var to = Path.Combine(Media, "ajout-" + hash + ext); if (!File.Exists(to)) { var tmp = to + ".tmp"; File.Copy(file, tmp, true); SafeFile.Move(tmp, to); } return Ref(to);
    }

    public void Save(JsonObject f)
    {
        var o = (JsonObject)f.DeepClone(); if (Loriot.Project.FormerName.Format(o) != Format) throw new InvalidDataException("pas un projet vidéo"); Directory.CreateDirectory(Dir); AtomicFile.Write(ProjectFile, DeterministicJson.ToBytes(o));
    }
    public JsonObject? Load()
    {
        try { return File.Exists(ProjectFile) && JsonNode.Parse(File.ReadAllText(ProjectFile)) is JsonObject o && Loriot.Project.FormerName.Format(o) == Format && ((int?)o["version"] ?? 1) <= 2 ? o : null; } catch (System.Text.Json.JsonException) { return null; }
    }
    /// <summary>Pistes laissées ouvertes par une panne.</summary>
    public JsonArray Interrupted() => new(Tracks.Where(k => File.Exists(Part(k)) && File.Exists(Part(k, ".log")) && new FileInfo(Part(k)).Length > 0).Select(k => (JsonNode)new JsonObject { ["k"] = k, ["log"] = File.ReadAllText(Part(k, ".log")), ["size"] = new FileInfo(Part(k)).Length }).ToArray());
    /// <summary>Dernière capture interrompue sous `root`, s'il y en a une.</summary>
    public static VideoStore? FindInterrupted(string root)
    {
        if (!Directory.Exists(root)) return null;
        foreach (var d in new DirectoryInfo(root).EnumerateDirectories().OrderByDescending(x => x.CreationTimeUtc).Take(20)) { var s = new VideoStore(d.FullName); if (File.Exists(s.ProjectFile) || !Directory.Exists(s.Media)) continue; if (s.Interrupted().Any(x => (string?)x!["k"] is "screen" or "cam")) return s; }
        return null;
    }
    /// <summary>Dossier d'une prise abandonnée : retiré s'il ne contient rien d'autre.</summary>
    public void RemoveIfEmpty() { try { if (Directory.Exists(Media) && !Directory.EnumerateFileSystemEntries(Media).Any()) Directory.Delete(Media); if (Directory.Exists(Dir) && !Directory.EnumerateFileSystemEntries(Dir).Any()) Directory.Delete(Dir); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
}

/// <summary>Nom d'une combinaison de touches (F-110). Rien n'est rendu pour une frappe ordinaire : un texte tapé n'est jamais relevé.</summary>
public static class KeyNames
{
    private static readonly Dictionary<int, (string Fr, string En)> Special = new()
    {
        [0x08] = ("Retour arrière", "Backspace"), [0x09] = ("Tab", "Tab"), [0x0D] = ("Entrée", "Enter"), [0x1B] = ("Échap", "Esc"), [0x20] = ("Espace", "Space"), [0x21] = ("Page préc.", "Page Up"), [0x22] = ("Page suiv.", "Page Down"), [0x23] = ("Fin", "End"), [0x24] = ("Début", "Home"),
        [0x25] = ("←", "←"), [0x26] = ("↑", "↑"), [0x27] = ("→", "→"), [0x28] = ("↓", "↓"), [0x2C] = ("Impr. écran", "Print Screen"), [0x2D] = ("Inser", "Insert"), [0x2E] = ("Suppr", "Delete"), [0x6B] = ("+", "+"), [0x6D] = ("−", "−"), [0xBB] = ("+", "+"), [0xBD] = ("−", "−"),
    };
    /// <param name="layout">caractère de la touche dans la disposition active, si elle en a un</param>
    public static string? Of(int vk, bool ctrl, bool alt, bool shift, bool win, bool altGr, bool fr, string? layout = null)
    {
        if (vk is 0x10 or 0x11 or 0x12 or 0x14 or 0x5B or 0x5C or (>= 0xA0 and <= 0xA5)) return null;           // la touche de combinaison seule
        if (altGr) return null;                                                                                  // AltGr écrit un caractère (@, #, €…)
        var f = vk is >= 0x70 and <= 0x87; if (!ctrl && !alt && !win && !f && vk != 0x1B) return null;
        var name = f ? "F" + (vk - 0x6F) : vk is >= 0x41 and <= 0x5A ? ((char)vk).ToString() : vk is >= 0x60 and <= 0x69 ? ((char)(vk - 0x30)).ToString() : Special.TryGetValue(vk, out var s) ? (fr ? s.Fr : s.En) : vk is >= 0x30 and <= 0x39 ? ((char)vk).ToString() : string.IsNullOrWhiteSpace(layout) ? null : layout!.ToUpperInvariant();
        return name == null ? null : string.Join(" + ", new[] { win ? "Windows" : null, ctrl ? "Ctrl" : null, alt ? "Alt" : null, shift ? fr ? "Maj" : "Shift" : null, name }.Where(x => x != null));
    }
    /// <summary>Position dans la source filmée, de 0 à 1 ; null si le point est dehors.</summary>
    public static (double X, double Y)? Within(int x, int y, (int L, int T, int W, int H) r) => r.W <= 0 || r.H <= 0 || x < r.L || y < r.T || x >= r.L + r.W || y >= r.T + r.H ? null : ((double)(x - r.L) / r.W, (double)(y - r.T) / r.H);
}
