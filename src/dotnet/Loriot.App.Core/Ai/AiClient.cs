using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Loriot.App.Ai;

/// <summary>Échec expliqué à l'auteur : `Code` choisit la phrase (`ai.e.*`), `Detail` la complète.</summary>
public sealed class AiException(string code, string detail = "") : Exception(code + (detail.Length > 0 ? " : " + detail : "")) { public string Code { get; } = code; public string Detail { get; } = detail; }

public interface IAiEngine { int Chunk { get; } Task<string> Ask(string task, string system, string user, CancellationToken ct); /// <summary>Même demande, avec une image JPEG.</summary>
    Task<string> Look(string task, string system, string user, byte[] jpeg, CancellationToken ct) => throw new AiException("noVision"); }

/// <summary>
/// Dialogue avec le moteur : interface « chat completions » (modèles locaux et plusieurs services) ou « messages » d'Anthropic.
/// Jamais de redirection suivie : le texte et la clé ne partent que vers l'adresse réglée.
/// </summary>
public sealed class AiClient : IAiEngine, IDisposable
{
    private readonly AiSettings _s; private readonly string? _key; private readonly AiLog? _log; private readonly HttpClient _http;
    public int Chunk => _s.Chunk;
    public AiClient(AiSettings s, string? key, AiLog? log = null, HttpMessageHandler? handler = null)
    {
        if (s.Mode == AiMode.None) throw new AiException("none"); if (s.Problem() is { } p) throw new AiException(p); if (s.Mode == AiMode.Service && string.IsNullOrEmpty(key)) throw new AiException("key");
        _s = s; _key = key; _log = log; _http = new HttpClient(handler ?? new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = s.Mode == AiMode.Service, ConnectTimeout = TimeSpan.FromSeconds(15) }) { Timeout = TimeSpan.FromMinutes(s.Mode == AiMode.Local ? 20 : 5) };
    }
    public void Dispose() => _http.Dispose();

    private HttpRequestMessage Request(HttpMethod m, string path)
    {
        var r = new HttpRequestMessage(m, _s.Url + path); r.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (_s.Api == AiApi.Anthropic) { r.Headers.Add("anthropic-version", "2023-06-01"); if (!string.IsNullOrEmpty(_key)) r.Headers.TryAddWithoutValidation("x-api-key", _key); } else if (!string.IsNullOrEmpty(_key)) r.Headers.TryAddWithoutValidation("Authorization", "Bearer " + _key); return r;
    }

    private async Task<JsonNode> Send(HttpRequestMessage r, CancellationToken ct)
    {
        try
        {
            using var a = await _http.SendAsync(r, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false); var t = await a.Content.ReadAsStringAsync(ct).ConfigureAwait(false); var code = (int)a.StatusCode;
            if (!a.IsSuccessStatusCode) throw new AiException(code switch { 401 or 403 => "denied", 404 => "notFound", 429 => "busy", 413 => "tooLong", >= 300 and < 400 => "redirect", >= 500 => "server", _ => "refused" }, Reason(t) is { Length: > 0 } x ? x : "HTTP " + code);
            try { return JsonNode.Parse(t) ?? throw new AiException("answer"); } catch (JsonException) { throw new AiException("answer"); }
        }
        catch (HttpRequestException e) { throw new AiException("unreachable", e.InnerException?.Message ?? e.Message); }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested) { throw new AiException("slow"); }
    }
    internal static string Reason(string body) { try { var e = JsonNode.Parse(body) is JsonObject o ? o["error"] ?? o["message"] ?? o["detail"] : null; var t = e is JsonObject x ? x["message"]?.ToString() : e?.ToString(); t = Regex.Replace(t ?? "", @"\s+", " ").Trim(); return t.Length > 300 ? t[..300] + "…" : t; } catch (JsonException) { return ""; } }

    /// <summary>Modèles proposés par le moteur : sert aussi à vérifier l'adresse et la clé, sans envoyer aucun contenu.</summary>
    public async Task<List<string>> Models(CancellationToken ct)
    {
        using var r = Request(HttpMethod.Get, "/models" + (_s.Api == AiApi.Anthropic ? "?limit=100" : "")); var j = await Send(r, ct).ConfigureAwait(false);
        return ((j as JsonObject)?["data"] as JsonArray ?? j as JsonArray ?? throw new AiException("answer")).Select(x => (string?)(x as JsonObject)?["id"]).OfType<string>().Distinct().Order(StringComparer.OrdinalIgnoreCase).Take(300).ToList();
    }

    /// <summary>Rend la mémoire graphique prise par un modèle local (Ollama), pour laisser la place au modèle d'images ; sans effet ni erreur ailleurs.</summary>
    public async Task Unload(CancellationToken ct)
    {
        if (!_s.OnThisComputer) return;
        try { using var c = CancellationTokenSource.CreateLinkedTokenSource(ct); c.CancelAfter(TimeSpan.FromSeconds(10)); using var r = new HttpRequestMessage(HttpMethod.Post, new Uri(new Uri(_s.Url), "/api/generate")) { Content = new StringContent(new JsonObject { ["model"] = _s.Model, ["keep_alive"] = 0 }.ToJsonString(), System.Text.Encoding.UTF8, "application/json") }; using var a = await _http.SendAsync(r, c.Token).ConfigureAwait(false); }
        catch (Exception e) when (e is HttpRequestException || e is OperationCanceledException && !ct.IsCancellationRequested) { }
    }

    public Task<string> Ask(string task, string system, string user, CancellationToken ct) => Send(task, system, user, null, ct);
    public async Task<string> Look(string task, string system, string user, byte[] jpeg, CancellationToken ct)
    {
        try { return await Send(task, system, user, jpeg, ct).ConfigureAwait(false); } catch (AiException e) when (e.Code is "refused" or "server") { throw new AiException("noVision", e.Detail); }   // un modèle sans vision refuse l'image
    }
    private async Task<string> Send(string task, string system, string user, byte[]? jpeg, CancellationToken ct)
    {
        if (_s.Model.Length == 0) throw new AiException("model"); var watch = Stopwatch.StartNew(); var result = "ok"; var got = 0;
        try
        {
            var anth = _s.Api == AiApi.Anthropic; JsonObject M(string role, string t) => new() { ["role"] = role, ["content"] = t };
            JsonObject U() { if (jpeg == null) return M("user", user); var b = System.Convert.ToBase64String(jpeg); var text0 = new JsonObject { ["type"] = "text", ["text"] = user }; return new() { ["role"] = "user", ["content"] = anth ? new JsonArray(new JsonObject { ["type"] = "image", ["source"] = new JsonObject { ["type"] = "base64", ["media_type"] = "image/jpeg", ["data"] = b } }, text0) : new JsonArray(text0, new JsonObject { ["type"] = "image_url", ["image_url"] = new JsonObject { ["url"] = "data:image/jpeg;base64," + b } }) }; }
            var body = anth ? new JsonObject { ["model"] = _s.Model, ["max_tokens"] = 16000, ["system"] = system, ["messages"] = new JsonArray(U()) } : new JsonObject { ["model"] = _s.Model, ["stream"] = false, ["messages"] = new JsonArray(M("system", system), U()) };
            using var r = Request(HttpMethod.Post, anth ? "/messages" : "/chat/completions"); r.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"); var j = await Send(r, ct).ConfigureAwait(false); string? text, stop;
            if (anth) { stop = (string?)j["stop_reason"]; text = string.Concat(((j["content"] as JsonArray) ?? new()).OfType<JsonObject>().Where(c => (string?)c["type"] == "text").Select(c => (string?)c["text"])); }
            else { var c = (j["choices"] as JsonArray)?.FirstOrDefault() as JsonObject; stop = (string?)c?["finish_reason"]; text = c?["message"]?["content"] switch { JsonValue v => v.ToString(), JsonArray a => string.Concat(a.OfType<JsonObject>().Select(x => (string?)x["text"])), _ => null }; }
            if (!anth && j["usage"] is JsonObject u && u["prompt_tokens"] is JsonValue pv && pv.TryGetValue<int>(out var read) && user.Length > 3000 && read > 0 && (system.Length + user.Length) / (double)read > 6.5) throw new AiException("window", _s.Model);   // certains moteurs locaux coupent le texte sans le dire
            text = Regex.Replace(text ?? "", @"^\s*<think>.*?</think>", "", RegexOptions.Singleline).Trim(); got = text.Length;
            if (stop is "refusal" or "content_filter") throw new AiException("declined"); if (stop is "max_tokens" or "length") throw new AiException("cut"); if (text.Length == 0) throw new AiException("empty"); return text;
        }
        catch (AiException e) { result = e.Code; throw; }
        catch (OperationCanceledException) { result = "interrompu"; throw; }
        finally { _log?.Add(_s.Host, _s.Model, task, system.Length + user.Length + (jpeg?.Length ?? 0), got, watch.ElapsedMilliseconds, result); }
    }
}
