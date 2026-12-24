using System.Diagnostics;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Loriot.App.Ai;

/// <summary>Création d'images par un service ou un serveur choisi par l'auteur (F-163), interface « images/generations ». Seule la description part.</summary>
public sealed class ImageClient(ImageSettings s, string? key, AiLog? log = null, HttpMessageHandler? handler = null)
{
    private const int Max = 40_000_000;
    public static readonly Dictionary<string, string> Sizes = new() { ["wide"] = "1536x1024", ["photo"] = "1536x1024", ["square"] = "1024x1024", ["tall"] = "1024x1536" };
    public async Task<byte[]> Make(string prompt, string shape, bool clear, CancellationToken ct)
    {
        if (s.Problem() is { } p) throw new AiException(p); if (s.Model.Length == 0) throw new AiException("model"); var watch = Stopwatch.StartNew(); var result = "ok"; var got = 0;
        using var http = new HttpClient(handler ?? new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = !AiSettings.IsPrivate(new Uri(s.Url).Host), ConnectTimeout = TimeSpan.FromSeconds(15) }, handler == null) { Timeout = TimeSpan.FromMinutes(10) };
        try
        {
            var body = new JsonObject { ["model"] = s.Model, ["prompt"] = prompt, ["n"] = 1, ["size"] = Sizes.GetValueOrDefault(shape, "1024x1024") }; if (clear) { body["background"] = "transparent"; body["output_format"] = "png"; }
            using var q = new HttpRequestMessage(HttpMethod.Post, s.Url + "/images/generations") { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") }; if (!string.IsNullOrEmpty(key)) q.Headers.TryAddWithoutValidation("Authorization", "Bearer " + key);
            using var a = await http.SendAsync(q, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false); var t = await a.Content.ReadAsStringAsync(ct).ConfigureAwait(false); var code = (int)a.StatusCode;
            if (!a.IsSuccessStatusCode) { var why = AiClient.Reason(t); throw new AiException(code switch { 401 or 403 => "denied", 404 => "notFound", 429 => "busy", >= 300 and < 400 => "redirect", >= 500 => "server", _ => t.Contains("moderation", StringComparison.OrdinalIgnoreCase) || t.Contains("content_policy", StringComparison.OrdinalIgnoreCase) || t.Contains("safety", StringComparison.OrdinalIgnoreCase) ? "imageRefused" : "refused" }, why.Length > 0 ? why : "HTTP " + code); }
            JsonObject? d; try { d = (JsonNode.Parse(t)?["data"] as JsonArray)?.FirstOrDefault() as JsonObject; } catch (Exception e) when (e is JsonException or InvalidOperationException) { throw new AiException("answer"); }
            byte[] img;
            if ((string?)d?["b64_json"] is { Length: > 0 } b) { try { img = System.Convert.FromBase64String(b); } catch (FormatException) { throw new AiException("answer"); } }
            else if (Uri.TryCreate((string?)d?["url"], UriKind.Absolute, out var u) && (u.Scheme == "https" || u.Host == new Uri(s.Url).Host))
            {
                using var g = await http.GetAsync(u, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false); if (!g.IsSuccessStatusCode || g.Content.Headers.ContentLength > Max) throw new AiException("answer"); img = await g.Content.ReadAsByteArrayAsync(ct).ConfigureAwait(false);   // sans la clé
            }
            else throw new AiException("answer");
            if (img.Length > Max || Ext(img) == null) throw new AiException("answer"); got = img.Length; return Painter.Marked(img);
        }
        catch (AiException e) { result = e.Code; throw; }
        catch (HttpRequestException e) { result = "unreachable"; throw new AiException("unreachable", e.InnerException?.Message ?? e.Message); }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested) { result = "slow"; throw new AiException("slow"); }
        catch (OperationCanceledException) { result = "interrompu"; throw; }
        finally { log?.Add(s.Host, s.Model, "image", prompt.Length, got, watch.ElapsedMilliseconds, result); }
    }
    /// <summary>Extension d'après le contenu ; null : ce n'est pas une image connue.</summary>
    public static string? Ext(byte[] b) => b.Length < 12 ? null : b[0] == 137 && b[1] == 80 ? ".png" : b[0] == 0xff && b[1] == 0xd8 ? ".jpg" : b[0] == 'R' && b[1] == 'I' && b[8] == 'W' && b[9] == 'E' ? ".webp" : null;
    /// <summary>Dimensions d'un PNG ou d'un JPEG, sinon (0, 0).</summary>
    public static (int W, int H) SizeOf(byte[] b)
    {
        if (Ext(b) == ".png") return ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19], (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]);
        if (Ext(b) == ".jpg") for (var i = 2; i + 9 < b.Length && b[i] == 0xff;) { if (b[i + 1] is >= 0xc0 and <= 0xcf and not (0xc4 or 0xc8 or 0xcc)) return ((b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]); i += 2 + ((b[i + 2] << 8) | b[i + 3]); }
        return (0, 0);
    }
}

/// <summary>Moteur d'images : aucun, sur cet ordinateur, ou à une adresse choisie.</summary>
public sealed class ImageSettings
{
    public string Mode { get; set; } = "none"; public string Url { get; set; } = ""; public string Model { get; set; } = "";
    public string Host => Uri.TryCreate(Url, UriKind.Absolute, out var u) ? u.Authority : ""; public string SecretName => "Eapsilon/ia/" + Host;
    public string? Problem() => Mode != "service" ? null : !Uri.TryCreate(Url, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https") || u.UserInfo.Length > 0 || u.Query.Length > 0 ? "url" : u.Scheme == "https" || AiSettings.IsPrivate(u.Host) ? null : "https";
    public static ImageSettings From(JsonObject? o) => new() { Mode = (string?)o?["mode"] switch { "local" => "local", "service" => "service", _ => "none" }, Url = ((string?)o?["url"] ?? "").Trim().TrimEnd('/'), Model = ((string?)o?["model"] ?? "").Trim() };
    public JsonObject ToJson() => new() { ["mode"] = Mode, ["url"] = Url, ["model"] = Model };
}
