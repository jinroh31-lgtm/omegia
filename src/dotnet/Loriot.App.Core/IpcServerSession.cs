using Loriot.Ipc;

namespace Loriot.App;

public interface IAppHandlers
{
    void OnHello(HostHello hello, IpcServerSession session);
    void OnHostEvent(HostEvent ev, IpcServerSession session);
    void OnCommand(UiCommand cmd, IpcServerSession session);
    void OnDisconnected(IpcServerSession session);
}

/// <summary>
/// Côté application d'une connexion du canal (IF-2) : `host.hello` obligatoire en premier avec le jeton de session,
/// distribution des événements et commandes, envoi sérialisé de `ui.state`, surveillance par `app.ping`.
/// La couche transport (canal nommé ACL SID + CurrentUserOnly) est fournie par l'application Windows.
/// </summary>
public sealed class IpcServerSession
{
    private readonly Stream _s;
    private readonly string _token;
    private readonly int _appPid;
    private readonly IAppHandlers _h;
    private readonly SemaphoreSlim _write = new(1, 1);
    private long _nextId = 1;
    private readonly Dictionary<long, TaskCompletionSource<RpcMessage>> _pending = new();
    public HostHello? Hello { get; private set; }

    public IpcServerSession(Stream s, string sessionToken, int appPid, IAppHandlers handlers) { _s = s; _token = sessionToken; _appPid = appPid; _h = handlers; }

    public async Task RunAsync(CancellationToken ct)
    {
        try
        {
            while (!ct.IsCancellationRequested)
            {
                var text = await Framing.ReadAsync(_s, ct).ConfigureAwait(false);
                if (text == null) return;
                RpcMessage m;
                try { m = RpcMessage.Parse(text); }
                catch (FormatException) { await Send(RpcMessage.Error(null, RpcErrors.ParseError, "trame illisible"), ct).ConfigureAwait(false); continue; }
                if (m.IsResponse || (m.Method == null && m.ErrorCode != null))
                {
                    TaskCompletionSource<RpcMessage>? tcs;
                    lock (_pending) { _pending.Remove(m.Id ?? -1, out tcs); }
                    tcs?.TrySetResult(m);
                    continue;
                }
                if (Hello == null)
                {
                    if (m.Method != Methods.HostHello || m.Id == null || m.Params == null)
                    { await Send(RpcMessage.Error(m.Id, RpcErrors.InvalidRequest, "host.hello attendu"), ct).ConfigureAwait(false); return; }
                    var hello = HostHello.FromJson(m.Params);
                    if (!string.Equals(hello.SessionToken, _token, StringComparison.Ordinal))
                    { await Send(RpcMessage.Error(m.Id, RpcErrors.Unauthorized, "jeton de session invalide"), ct).ConfigureAwait(false); return; }
                    Hello = hello;
                    await Send(RpcMessage.Response(m.Id.Value, new HostHelloResult { AppPid = _appPid, SessionToken = _token }.ToJson()), ct).ConfigureAwait(false);
                    _h.OnHello(hello, this);
                    continue;
                }
                switch (m.Method)
                {
                    case Methods.HostEvent when m.Params != null: _h.OnHostEvent(HostEvent.FromJson(m.Params), this); break;
                    case Methods.UiCommand when m.Params != null: _h.OnCommand(UiCommand.FromJson(m.Params), this); break;
                    default:
                        if (m.Id != null) await Send(RpcMessage.Error(m.Id, RpcErrors.MethodNotFound, m.Method ?? ""), ct).ConfigureAwait(false);
                        break;
                }
            }
        }
        catch (Exception e) when (e is IOException or ObjectDisposedException or OperationCanceledException or EndOfStreamException) { }
        finally
        {
            lock (_pending) { foreach (var p in _pending.Values) p.TrySetCanceled(); _pending.Clear(); }
            _h.OnDisconnected(this);
        }
    }

    private async Task Send(RpcMessage m, CancellationToken ct)
    {
        await _write.WaitAsync(ct).ConfigureAwait(false);
        try { await Framing.WriteAsync(_s, m.Serialize(), ct).ConfigureAwait(false); }
        finally { _write.Release(); }
    }

    public Task PushUiState(UiState st, CancellationToken ct = default) => Send(RpcMessage.Notification(Methods.UiState, st.ToJson()), ct);

    /// <summary>Surveillance : vrai si le complément a répondu dans le délai.</summary>
    public async Task<bool> PingAsync(TimeSpan timeout, CancellationToken ct = default)
    {
        var id = Interlocked.Increment(ref _nextId);
        var tcs = new TaskCompletionSource<RpcMessage>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (_pending) _pending[id] = tcs;
        try
        {
            await Send(RpcMessage.Request(id, Methods.AppPing, new JsonObj()), ct).ConfigureAwait(false);
            var done = await Task.WhenAny(tcs.Task, Task.Delay(timeout, ct)).ConfigureAwait(false);
            return done == tcs.Task && tcs.Task.Result.ErrorCode == null;
        }
        catch (IOException) { return false; }
        finally { lock (_pending) _pending.Remove(id); }
    }
}
