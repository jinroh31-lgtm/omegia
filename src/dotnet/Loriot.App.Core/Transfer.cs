using System.Net;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using FluentFTP;
using FluentFTP.Exceptions;
using Loriot.App.Ai;
using Loriot.Project;
using Renci.SshNet;
using Renci.SshNet.Common;

namespace Loriot.App;

/// <summary>Serveur où déposer un module publié (F-150). Le mot de passe n'est jamais ici : il est dans le coffre de Windows.</summary>
public sealed record ServerAccount(string Id, string Name, string Protocol, string Host, int Port, string User, string Folder, string Web, string HostKey = "")
{
    public static readonly string[] Protocols = { "sftp", "ftps", "ftp" };
    public static int DefaultPort(string p) => p == "sftp" ? 22 : 21;
    public string Secret => "Omegia/serveur/" + Id;
    public JsonObject ToJson() => new() { ["id"] = Id, ["name"] = Name, ["protocol"] = Protocol, ["host"] = Host, ["port"] = Port, ["user"] = User, ["folder"] = Folder, ["web"] = Web, ["hostKey"] = HostKey };
    public static ServerAccount? From(JsonObject o)
    {
        string S(string k) => ((string?)o[k] ?? "").Trim(); var proto = S("protocol"); if (!Protocols.Contains(proto)) return null;
        var host = S("host"); var at = host.IndexOf("://", StringComparison.Ordinal); if (at >= 0) host = host[(at + 3)..]; host = host.TrimEnd('/');
        if (host.Length == 0 || Uri.CheckHostName(host) == UriHostNameType.Unknown) return null;
        var web = S("web"); if (web.Length > 0 && !(Uri.TryCreate(web, UriKind.Absolute, out var u) && u.Scheme is "http" or "https")) web = "";
        var port = o["port"] is JsonValue v && v.TryGetValue<int>(out var n) && n is > 0 and < 65536 ? n : DefaultPort(proto);
        return new ServerAccount(S("id").Length > 0 ? S("id") : Guid.NewGuid().ToString("N")[..12], S("name").Length > 0 ? S("name") : host, proto, host, port, S("user"), S("folder"), web, S("hostKey"));
    }
}

public sealed class ServerBook
{
    private readonly string _file; public List<ServerAccount> List { get; } = new();
    public ServerBook(string root)
    {
        _file = Path.Combine(root, "serveurs.json"); if (!File.Exists(_file)) return;
        try { if (JsonNode.Parse(File.ReadAllText(_file))?["servers"] is JsonArray a) List.AddRange(a.OfType<JsonObject>().Select(ServerAccount.From).OfType<ServerAccount>()); } catch (System.Text.Json.JsonException) { }
    }
    public void Put(ServerAccount a) { var i = List.FindIndex(x => x.Id == a.Id); if (i >= 0) List[i] = a; else List.Add(a); Save(); }
    public void Remove(string id, ISecretStore secrets) { if (List.FirstOrDefault(x => x.Id == id) is { } a) { secrets.Set(a.Secret, null); List.Remove(a); Save(); } }
    private void Save() => AtomicFile.Write(_file, DeterministicJson.ToBytes(new JsonObject { ["format"] = "omegia.servers", ["version"] = 1, ["servers"] = new JsonArray(List.Select(x => (JsonNode)x.ToJson()).ToArray()) }));
}

/// <summary>Refus expliqué à l'auteur : `code` est une clé de message, `detail` une précision (empreinte, réponse du serveur).</summary>
public sealed class TransferException(string code, string detail = "") : Exception(code + " " + detail) { public string Code { get; } = code; public string Detail { get; } = detail; }

/// <summary>Envoi d'un module publié vers un serveur FTP, FTPS ou SFTP. Rien n'est jamais supprimé sur le serveur.</summary>
public static class Transfer
{
    /// <summary>Fichiers à envoyer : le paquet seul pour une plateforme, sinon tout le dossier, la page d'entrée en dernier (le module en place reste cohérent si l'envoi s'interrompt).</summary>
    public static IReadOnlyList<(string Local, string Remote)> Plan(string moduleDir, string? zip)
    {
        if (zip != null) return new[] { (zip, Path.GetFileName(zip)) }; var top = Segment(Path.GetFileName(Path.TrimEndingDirectorySeparator(moduleDir)));
        return Directory.EnumerateFiles(moduleDir, "*", SearchOption.AllDirectories).Select(f => (Local: f, Rel: Path.GetRelativePath(moduleDir, f).Replace('\\', '/')))
            .Where(f => f.Rel != "LORIOT-MANIFEST.json").OrderBy(f => f.Rel == "index.html").ThenBy(f => f.Rel, StringComparer.Ordinal).Select(f => (f.Local, top + "/" + f.Rel)).ToList();
    }
    /// <summary>Nom de dossier sûr dans une adresse web : sans accent ni espace.</summary>
    public static string Segment(string s)
    {
        var t = new string(s.Normalize(System.Text.NormalizationForm.FormD).Where(c => System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c) != System.Globalization.UnicodeCategory.NonSpacingMark).Select(c => char.IsAsciiLetterOrDigit(c) || c is '.' or '_' ? c : '-').ToArray());
        while (t.Contains("--", StringComparison.Ordinal)) t = t.Replace("--", "-", StringComparison.Ordinal); t = t.Trim('-', '.'); return t.Length == 0 ? "module" : t;
    }
    public static string? WebAddress(ServerAccount a, IReadOnlyList<(string Local, string Remote)> plan) => a.Web.Length == 0 || plan.Count == 0 ? null : a.Web.TrimEnd('/') + "/" + Uri.EscapeDataString(plan[^1].Remote.Split('/')[0]) + (plan[^1].Remote.Contains('/') ? "/" : "");
    private static string Join(string folder, string rel) { folder = folder.Replace('\\', '/').TrimEnd('/'); return folder.Length == 0 ? rel : folder + "/" + rel; }

    /// <returns>Nombre de fichiers envoyés ; `files` vide : simple essai de connexion.</returns>
    public static async Task<int> SendAsync(ServerAccount a, string password, IReadOnlyList<(string Local, string Remote)> files, Action<int, int>? progress, CancellationToken ct)
    {
        try { return a.Protocol == "sftp" ? await Sftp(a, password, files, progress, ct).ConfigureAwait(false) : await Ftp(a, password, files, progress, ct).ConfigureAwait(false); }
        catch (Exception e) when (e is not (TransferException or OperationCanceledException))
        {
            throw e switch
            {
                FtpAuthenticationException or SshAuthenticationException => new TransferException("auth"),
                System.Security.Authentication.AuthenticationException or FtpInvalidCertificateException => new TransferException("certificate"),
                FtpSecurityNotAvailableException => new TransferException("noTls"),
                SftpPermissionDeniedException => new TransferException("denied"),
                SftpPathNotFoundException => new TransferException("folder"),
                FtpCommandException f => new TransferException(f.CompletionCode is "550" or "553" ? "denied" : "server", f.Message),
                System.Net.Sockets.SocketException or TimeoutException or SshConnectionException or SshOperationTimeoutException => new TransferException("unreachable", e.Message),
                _ => new TransferException("server", (e.InnerException ?? e).Message),
            };
        }
    }

    private static async Task<int> Ftp(ServerAccount a, string password, IReadOnlyList<(string Local, string Remote)> files, Action<int, int>? progress, CancellationToken ct)
    {
        // le certificat est vérifié par le système : un certificat refusé arrête l'envoi, sans contournement proposé
        var bad = false; await using var c = new AsyncFtpClient(a.Host, new NetworkCredential(a.User, password), a.Port, new FtpConfig { EncryptionMode = a.Protocol == "ftps" ? a.Port == 990 ? FtpEncryptionMode.Implicit : FtpEncryptionMode.Explicit : FtpEncryptionMode.None, ConnectTimeout = 15000, ReadTimeout = 30000, DataConnectionConnectTimeout = 15000, DataConnectionReadTimeout = 30000, RetryAttempts = 2 });
        c.ValidateCertificate += (_, e) => { e.Accept = e.PolicyErrors == System.Net.Security.SslPolicyErrors.None; bad |= !e.Accept; };
        try { await c.Connect(ct).ConfigureAwait(false); } catch (Exception) when (bad) { throw new TransferException("certificate"); }
        var n = 0; if (a.Folder.Length > 0 && !await c.DirectoryExists(a.Folder, ct).ConfigureAwait(false)) throw new TransferException("folder", a.Folder);
        foreach (var (local, remote) in files)
        {
            ct.ThrowIfCancellationRequested(); if (await c.UploadFile(local, Join(a.Folder, remote), FtpRemoteExists.Overwrite, true, FtpVerify.None, null, ct).ConfigureAwait(false) == FtpStatus.Failed) throw new TransferException("denied", remote); n++; progress?.Invoke(n, files.Count);
        }
        await c.Disconnect(ct).ConfigureAwait(false); return n;
    }

    private static async Task<int> Sftp(ServerAccount a, string password, IReadOnlyList<(string Local, string Remote)> files, Action<int, int>? progress, CancellationToken ct)
    {
        var info = new ConnectionInfo(a.Host, a.Port, a.User, new PasswordAuthenticationMethod(a.User, password), Interactive(a.User, password)) { Timeout = TimeSpan.FromSeconds(15) };
        using var c = new SftpClient(info) { OperationTimeout = TimeSpan.FromSeconds(60) }; string? seen = null;
        // première connexion : l'auteur confirme l'empreinte du serveur ; ensuite, une empreinte différente bloque l'envoi
        c.HostKeyReceived += (_, e) => { seen = "SHA256:" + System.Convert.ToBase64String(SHA256.HashData(e.HostKey)).TrimEnd('='); e.CanTrust = seen == a.HostKey; };
        try { await c.ConnectAsync(ct).ConfigureAwait(false); } catch (Exception) when (seen != null && seen != a.HostKey) { throw new TransferException(a.HostKey.Length == 0 ? "newHost" : "changedHost", seen); }
        if (a.Folder.Length > 0 && !await c.ExistsAsync(a.Folder, ct).ConfigureAwait(false)) throw new TransferException("folder", a.Folder);
        var made = new HashSet<string>(StringComparer.Ordinal); var n = 0;
        foreach (var (local, remote) in files)
        {
            ct.ThrowIfCancellationRequested(); var parts = remote.Split('/'); for (var i = 1; i < parts.Length; i++) { var d = Join(a.Folder, string.Join('/', parts[..i])); if (made.Add(d) && !await c.ExistsAsync(d, ct).ConfigureAwait(false)) await c.CreateDirectoryAsync(d, ct).ConfigureAwait(false); }
            await using var f = File.OpenRead(local); await c.UploadFileAsync(f, Join(a.Folder, remote), ct).ConfigureAwait(false); n++; progress?.Invoke(n, files.Count);
        }
        c.Disconnect(); return n;
    }
    private static KeyboardInteractiveAuthenticationMethod Interactive(string user, string password) { var k = new KeyboardInteractiveAuthenticationMethod(user); k.AuthenticationPrompt += (_, e) => { foreach (var p in e.Prompts) if (!p.IsEchoed) p.Response = password; }; return k; }
}

/// <summary>Partie « serveurs » de la fenêtre Publier : comptes, essai, confirmation d'empreinte, envoi. Aucun mot de passe ne repart vers la page.</summary>
public sealed class ServersController(ServerBook book, ISecretStore secrets, Strings s, Action<JsonObject> post)
{
    private ServerAccount? _pending; private string _pendingFor = ""; private bool _busy;
    public Func<ServerAccount, string, IReadOnlyList<(string Local, string Remote)>, Action<int, int>?, CancellationToken, Task<int>> Sender { get; init; } = Transfer.SendAsync;
    public JsonObject State(string? select = null) => new() { ["type"] = "servers", ["select"] = select, ["list"] = new JsonArray(book.List.Select(a => { var o = a.ToJson(); o["hasPassword"] = secrets.Get(a.Secret) is { Length: > 0 }; return (JsonNode)o; }).ToArray()) };
    private void Say(string key, params (string, object)[] args) => post(new JsonObject { ["type"] = "server", ["text"] = s[key, args] });

    public async Task HandleAsync(JsonObject m, string? moduleDir, string? zip, CancellationToken ct)
    {
        var id = (string?)m["id"] ?? ""; var known = book.List.FirstOrDefault(x => x.Id == id);
        switch ((string?)m["action"])
        {
            case "save":
                if (m["server"] is not JsonObject o || ServerAccount.From(o) is not { } a || a.User.Length == 0) { Say("server.incomplete"); return; }
                // une empreinte ne vaut que pour l'adresse où elle a été confirmée ; un mot de passe aussi
                var old = book.List.FirstOrDefault(x => x.Id == a.Id); var same = old != null && old.Host.Equals(a.Host, StringComparison.OrdinalIgnoreCase) && old.Port == a.Port && old.Protocol == a.Protocol;
                a = a with { HostKey = same ? old!.HostKey : "" }; book.Put(a); if ((string?)m["password"] is { Length: > 0 } pw) secrets.Set(a.Secret, pw); else if (old != null && !same) secrets.Set(a.Secret, null);
                post(State(a.Id)); Say("server.saved"); break;
            case "remove": book.Remove(id, secrets); post(State()); Say("server.removed"); break;
            case "trust": if (_pending is { } p && p.Id == id) { book.Put(p); _pending = null; await Go(p, _pendingFor, moduleDir, zip, ct); } break;
            case "test": case "send": if (known != null) await Go(known, (string)m["action"]!, moduleDir, zip, ct); break;
        }
    }

    private async Task Go(ServerAccount a, string what, string? moduleDir, string? zip, CancellationToken ct)
    {
        if (_busy) return; if (secrets.Get(a.Secret) is not { Length: > 0 } pw) { Say("server.noPassword"); return; } if (what == "send" && moduleDir == null) { Say("server.nothing"); return; }
        _busy = true; try
        {
            var plan = what == "send" ? Transfer.Plan(moduleDir!, zip) : Array.Empty<(string, string)>(); Say(what == "send" ? "server.sending" : "server.testing", ("n", 0), ("t", plan.Count)); var last = Environment.TickCount64;
            var n = await Sender(a, pw, plan, (i, t) => { if (Environment.TickCount64 - last < 400 && i < t) return; last = Environment.TickCount64; Say("server.sending", ("n", i), ("t", t)); }, ct);
            var web = Transfer.WebAddress(a, plan); post(new JsonObject { ["type"] = "server", ["done"] = what, ["text"] = what == "send" ? s["server.sent", ("n", n), ("s", a.Name)] : s["server.ok"], ["link"] = what == "send" ? web : null });
        }
        catch (TransferException e)
        {
            if (e.Code == "newHost") { _pending = a with { HostKey = e.Detail }; _pendingFor = what; post(new JsonObject { ["type"] = "server", ["trust"] = a.Id, ["text"] = s["server.err.newHost", ("h", a.Host), ("k", e.Detail)] }); }
            else Say("server.err." + e.Code, ("d", e.Detail), ("h", a.Host));
        }
        finally { _busy = false; }
    }
}
