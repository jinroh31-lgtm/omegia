using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Security.Principal;
using System.Threading;
using Loriot.Ipc;

namespace Loriot.AddIn
{
    /// <summary>
    /// Côté complément du canal nommé (IF-2). Fil d'arrière-plan unique : connexion, `host.hello`, lecture des
    /// `ui.state` / `app.ping`. Aucun appel bloquant sur le fil de l'hôte : les envois passent par une file.
    /// Lancement paresseux et relance de l'application à la commande suivante (F-182).
    /// </summary>
    internal sealed class AppChannel : IDisposable
    {
        private readonly Func<HostHello> _hello;
        private readonly Action<UiState> _onUiState;
        private readonly Action<bool> _onConnectionChanged;
        private readonly BlockingCollection<string> _outbox = new BlockingCollection<string>(256);
        private readonly CancellationTokenSource _cts = new CancellationTokenSource();
        private readonly object _writeGate = new object();
        private NamedPipeClientStream? _pipe;
        private Thread? _thread;
        private long _nextId = 1;
        private volatile bool _wantApp;
        private DateTime _lastLaunch = DateTime.MinValue;

        public int AppPid { get; private set; }
        public bool Connected => _pipe != null && _pipe.IsConnected && AppPid != 0;

        public AppChannel(Func<HostHello> hello, Action<UiState> onUiState, Action<bool> onConnectionChanged)
        {
            _hello = hello; _onUiState = onUiState; _onConnectionChanged = onConnectionChanged;
        }

        public void Start()
        {
            _thread = new Thread(Run) { IsBackground = true, Name = "eapsilon-canal" };
            _thread.Start();
            new Thread(Pump) { IsBackground = true, Name = "eapsilon-envoi" }.Start();
        }

        /// <summary>Notification à envoyer (fil quelconque, non bloquant). Les messages en trop sont abandonnés.</summary>
        public void Send(string method, JsonObj p) => _outbox.TryAdd(RpcMessage.Notification(method, p).Serialize());

        /// <summary>Demande l'application : la lance si elle ne répond pas (commande du ruban).</summary>
        public void EnsureApp() => _wantApp = true;

        private void Pump()
        {
            try
            {
                foreach (var msg in _outbox.GetConsumingEnumerable(_cts.Token))
                {
                    // Une commande attend jusqu'à 15 s la connexion (lancement de l'application), puis est abandonnée.
                    var until = DateTime.UtcNow.AddSeconds(15);
                    while (!Connected && DateTime.UtcNow < until && !_cts.IsCancellationRequested) Thread.Sleep(100);
                    if (!Connected) { Log.Write("canal: message abandonné (application absente)"); continue; }
                    try { lock (_writeGate) Framing.Write(_pipe!, msg); }
                    catch (Exception ex) { Log.Write("canal: écriture " + ex.GetType().Name); }
                }
            }
            catch (OperationCanceledException) { }
        }

        private void Run()
        {
            while (!_cts.IsCancellationRequested)
            {
                try
                {
                    if (!TryConnect())
                    {
                        if (_wantApp) LaunchApp();
                        Thread.Sleep(_wantApp ? 250 : 2000);
                        continue;
                    }
                    _wantApp = false;
                    _onConnectionChanged(true);
                    ReadLoop();
                }
                catch (Exception ex) { Log.Write("canal: " + ex.GetType().Name); }
                finally
                {
                    if (AppPid != 0) { AppPid = 0; _onConnectionChanged(false); }
                    try { _pipe?.Dispose(); } catch { }
                    _pipe = null;
                }
                Thread.Sleep(500);
            }
        }

        private bool TryConnect()
        {
            var name = PipeNaming.ForSid(WindowsIdentity.GetCurrent().User!.Value);
            var p = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous);
            try { p.Connect(300); }
            catch { p.Dispose(); return false; }
            _pipe = p;
            var hello = _hello();
            hello.SessionToken = ReadSession()?.SessionToken ?? "";
            var id = Interlocked.Increment(ref _nextId);
            lock (_writeGate) Framing.Write(p, RpcMessage.Request(id, Methods.HostHello, hello.ToJson()).Serialize());
            var reply = Framing.Read(p);
            if (reply == null) return false;
            var m = RpcMessage.Parse(reply);
            if (m.ErrorCode != null || !(m.Result is JsonObj r)) { Log.Write("canal: poignée de main refusée"); return false; }
            AppPid = HostHelloResult.FromJson(r).AppPid;
            Log.Write("canal: connecté");
            return true;
        }

        private void ReadLoop()
        {
            while (!_cts.IsCancellationRequested)
            {
                var text = Framing.Read(_pipe!);
                if (text == null) return;
                RpcMessage m;
                try { m = RpcMessage.Parse(text); } catch (FormatException) { continue; }
                if (m.Method == Methods.UiState && m.Params != null) _onUiState(UiState.FromJson(m.Params));
                else if (m.Method == Methods.AppPing && m.Id != null)
                    lock (_writeGate) Framing.Write(_pipe!, RpcMessage.Response(m.Id.Value, new JsonObj().Set("ok", true)).Serialize());
            }
        }

        private static SessionFile? ReadSession()
        {
            try
            {
                var f = SessionFile.PathIn(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
                return File.Exists(f) ? SessionFile.TryParse(File.ReadAllText(f)) : null;
            }
            catch { return null; }
        }

        /// <summary>Chemin de l'application : %LOCALAPPDATA%\loriot\current.txt → app\&lt;ver&gt;\app\Eapsilon.exe (§8.1).</summary>
        internal static string? AppPath()
        {
            var la = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            try
            {
                var cur = Path.Combine(la, "loriot", "current.txt");
                if (File.Exists(cur))
                {
                    var ver = File.ReadAllText(cur).Trim();
                    if (ver.Length > 0 && ver.IndexOfAny(Path.GetInvalidFileNameChars()) < 0)
                    {
                        var exe = Path.Combine(la, "loriot", "app", ver, "app", "Eapsilon.exe");
                        if (File.Exists(exe)) return exe;
                    }
                }
                // Repli : application voisine du complément (paquet de déploiement).
                var here = Path.GetDirectoryName(typeof(AppChannel).Assembly.Location) ?? "";
                var sib = Path.GetFullPath(Path.Combine(here, "..", "app", "Eapsilon.exe"));
                return File.Exists(sib) ? sib : null;
            }
            catch { return null; }
        }

        private void LaunchApp()
        {
            if ((DateTime.UtcNow - _lastLaunch).TotalSeconds < 10) return;
            _lastLaunch = DateTime.UtcNow;
            var exe = AppPath();
            if (exe == null) { Log.Write("canal: application introuvable"); _wantApp = false; return; }
            try
            {
                var p = Process.Start(new ProcessStartInfo(exe, "--from-addin") { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe) });
                if (p != null) Native.AllowSetForegroundWindow(p.Id);
                Log.Write("canal: application lancée");
            }
            catch (Exception ex) { Log.Write("canal: lancement " + ex.GetType().Name); }
        }

        public void Dispose()
        {
            _cts.Cancel();
            try { _pipe?.Dispose(); } catch { }
        }
    }
}
