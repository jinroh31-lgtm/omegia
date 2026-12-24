using System.Net;
using System.Net.Sockets;
using System.Text.Json.Nodes;
using Loriot.Project;

namespace Loriot.App.Ai;

/// <summary>Coffre des clés d'API : gestionnaire d'identification de Windows dans l'application, mémoire dans les tests.</summary>
public interface ISecretStore { string? Get(string name); void Set(string name, string? value); }
public sealed class MemorySecrets : ISecretStore { private readonly Dictionary<string, string> _d = new(); public string? Get(string n) => _d.GetValueOrDefault(n); public void Set(string n, string? v) { if (string.IsNullOrEmpty(v)) _d.Remove(n); else _d[n] = v; } }

public enum AiMode { None, Local, Service }
public enum AiApi { OpenAi, Anthropic }

/// <summary>
/// Moteur d'IA choisi par l'auteur (F-158) : aucun par défaut, un modèle chez lui, ou un service en ligne avec sa propre clé.
/// Rangé dans `ia.json`, à part des préférences exportables ; la clé n'y figure jamais.
/// </summary>
public sealed class AiSettings
{
    public AiMode Mode { get; set; }
    public AiApi Api { get; set; }
    public string Url { get; set; } = "";
    public string Model { get; set; } = "";
    public ImageSettings Images { get; set; } = new();

    public static readonly (string Id, AiMode Mode, AiApi Api, string Url)[] Presets =
    {
        ("ollama", AiMode.Local, AiApi.OpenAi, "http://127.0.0.1:11434/v1"), ("lmstudio", AiMode.Local, AiApi.OpenAi, "http://127.0.0.1:1234/v1"),
        ("anthropic", AiMode.Service, AiApi.Anthropic, "https://api.anthropic.com/v1"), ("openai", AiMode.Service, AiApi.OpenAi, "https://api.openai.com/v1"), ("mistral", AiMode.Service, AiApi.OpenAi, "https://api.mistral.ai/v1"),
    };

    public bool Ready => Mode != AiMode.None && Problem() == null && Model.Length > 0;
    public string Host => Uri.TryCreate(Url, UriKind.Absolute, out var u) ? u.Authority : "";
    public string SecretName => "Eapsilon/ia/" + Host;
    /// <summary>Le moteur tourne sur cet ordinateur même : ce qu'on lui confie n'en sort pas.</summary>
    public bool OnThisComputer => Ready && Mode == AiMode.Local && Uri.TryCreate(Url, UriKind.Absolute, out var u) && u.IsLoopback;
    /// <summary>Caractères de texte envoyés en une fois : un modèle local a souvent une mémoire courte et ignore le reste sans le dire.</summary>
    public int Chunk => Mode == AiMode.Local ? 6_000 : 24_000;

    /// <summary>Adresse refusée : code du motif, ou null.</summary>
    public string? Problem()
    {
        if (Mode == AiMode.None) return null; if (!Uri.TryCreate(Url, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https") || u.UserInfo.Length > 0 || u.Query.Length > 0) return "url";
        if (Mode == AiMode.Service) return u.Scheme == "https" ? null : "https"; return IsPrivate(u.Host) ? null : "public";
    }

    /// <summary>Machine de l'auteur ou de son réseau : « modèle chez moi » ne doit jamais désigner un serveur d'Internet.</summary>
    public static bool IsPrivate(string host)
    {
        host = host.Trim('[', ']').ToLowerInvariant();
        if (IPAddress.TryParse(host, out var ip))
        {
            if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4(); if (IPAddress.IsLoopback(ip)) return true; var b = ip.GetAddressBytes();
            if (ip.AddressFamily == AddressFamily.InterNetwork) return b[0] == 10 || b[0] == 172 && b[1] is >= 16 and < 32 || b[0] == 192 && b[1] == 168 || b[0] == 169 && b[1] == 254 || b[0] == 100 && b[1] is >= 64 and < 128;
            return (b[0] & 0xfe) == 0xfc || b[0] == 0xfe && (b[1] & 0xc0) == 0x80;
        }
        return !host.Contains('.') || host.EndsWith(".local", StringComparison.Ordinal) || host.EndsWith(".lan", StringComparison.Ordinal) || host.EndsWith(".home", StringComparison.Ordinal) || host.EndsWith(".home.arpa", StringComparison.Ordinal) || host.EndsWith(".internal", StringComparison.Ordinal) || host.EndsWith(".localhost", StringComparison.Ordinal) || host.EndsWith(".ts.net", StringComparison.Ordinal);
    }

    public static string PathIn(string root) => Path.Combine(root, "ia.json");
    public static AiSettings Load(string root)
    {
        try { return File.Exists(PathIn(root)) && JsonNode.Parse(File.ReadAllText(PathIn(root))) is JsonObject o ? From(o) : new(); }
        catch (Exception e) when (e is System.Text.Json.JsonException or IOException or InvalidOperationException) { return new(); }   // illisible : aucun moteur, donc aucun envoi
    }
    public static AiSettings From(JsonObject o) => new()
    {
        Mode = (string?)o["mode"] switch { "local" => AiMode.Local, "service" => AiMode.Service, _ => AiMode.None }, Api = (string?)o["api"] == "anthropic" ? AiApi.Anthropic : AiApi.OpenAi,
        Url = ((string?)o["url"] ?? "").Trim().TrimEnd('/'), Model = ((string?)o["model"] ?? "").Trim(), Images = ImageSettings.From(o["images"] as JsonObject),
    };
    public JsonObject ToJson() => new() { ["mode"] = Mode.ToString().ToLowerInvariant(), ["api"] = Api == AiApi.Anthropic ? "anthropic" : "openai", ["url"] = Url, ["model"] = Model, ["images"] = Images.ToJson() };
    public void Save(string root) => AtomicFile.Write(PathIn(root), DeterministicJson.ToBytes(ToJson()));
}

/// <summary>Journal local des requêtes (F-158) : quand, où, quel modèle, quelle taille, quel résultat ; jamais le contenu ni la clé.</summary>
public sealed class AiLog(string root)
{
    public string File { get; } = Path.Combine(root, "logs", "ia.jsonl"); private readonly object _gate = new();
    public void Add(string host, string model, string task, int sent, int received, long ms, string result)
    {
        var o = new JsonObject { ["date"] = DateTime.Now.ToString("s"), ["destination"] = host, ["modele"] = model, ["fonction"] = task, ["caracteresEnvoyes"] = sent, ["caracteresRecus"] = received, ["ms"] = ms, ["resultat"] = result };
        lock (_gate) try { Directory.CreateDirectory(Path.GetDirectoryName(File)!); if (new FileInfo(File) is { Exists: true, Length: > 2_000_000 }) System.IO.File.Move(File, File + ".ancien", true); System.IO.File.AppendAllText(File, o.ToJsonString(new() { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }) + "\n"); } catch (IOException) { }
    }
}
