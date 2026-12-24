using System.Collections.Concurrent;
using System.Globalization;

namespace Loriot.HostBridge;

/// <summary>Fil unique d'exécution des appels à l'hôte (STA sous Windows). Tous les appels COM y sont sérialisés.</summary>
public sealed class DedicatedWorker : IDisposable
{
    private readonly BlockingCollection<Action> _q = new();
    private readonly Thread _t;
    public int ThreadId { get; private set; }

    public DedicatedWorker(bool sta, string name = "omegia-hote", Action? onStart = null)
    {
        _t = new Thread(() =>
        {
            ThreadId = Environment.CurrentManagedThreadId;
            onStart?.Invoke(); // ex. CoRegisterMessageFilter sur ce fil
            foreach (var a in _q.GetConsumingEnumerable()) a();
        }) { IsBackground = true, Name = name };
        if (sta && OperatingSystem.IsWindows()) _t.SetApartmentState(ApartmentState.STA);
        _t.Start();
    }

    public Task<T> Run<T>(Func<T> f, CancellationToken ct)
    {
        var tcs = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        ct.Register(() => tcs.TrySetCanceled(ct));
        _q.Add(() =>
        {
            if (ct.IsCancellationRequested) { tcs.TrySetCanceled(ct); return; }
            try { tcs.TrySetResult(f()); } catch (Exception e) { tcs.TrySetException(e); }
        });
        return tcs.Task;
    }

    public int Pending => _q.Count;
    public void Dispose() => _q.CompleteAdding();
}

/// <summary>
/// HostGateway (IF-3) : file STA unique, garde d'hôte (boîte de dialogue, diaporama, enregistrement ⇒ mise en file),
/// nouvel essai des appels rejetés (50 → 800 ms, abandon après 30 s), écritures groupées pour l'annulation dans l'hôte
/// (`StartNewUndoEntry`), annoncées et journalisées ; présentation en lecture seule ⇒ écriture refusée.
/// </summary>
public sealed class HostGatewayCore : IHostSession, IHostExport, IHostCommands, IHostWrites, IDisposable
{
    // HRESULT d'appel rejeté par une application occupée (le filtre de messages les traite aussi).
    public const int RpcCallRejected = unchecked((int)0x80010001);
    public const int RpcServerCallRetryLater = unchecked((int)0x8001010A);

    private readonly IComInvoker _c;
    private readonly Func<object> _app;
    private readonly Func<string> _presentation;
    private readonly Func<HostBusyReason> _guard;
    private readonly DedicatedWorker _worker;
    private readonly Action<HostWriteAnnouncement> _announce;
    private readonly Action<string> _log;
    private readonly OmReader _reader;
    private readonly ConcurrentQueue<Func<CancellationToken, Task>> _pendingWrites = new();
    private int _draining;

    public TimeSpan BusyPoll { get; init; } = TimeSpan.FromMilliseconds(250);
    public TimeSpan GiveUpAfter { get; init; } = TimeSpan.FromSeconds(30);
    public event Action<HostBusyReason>? BusyChanged;
    private HostBusyReason _lastBusy;

    public HostGatewayCore(IComInvoker invoker, Func<object> application, Func<string> presentationFullName, Func<HostBusyReason> guard,
        DedicatedWorker worker, Action<HostWriteAnnouncement>? announce = null, Action<string>? log = null)
    {
        _c = invoker; _app = application; _presentation = presentationFullName; _guard = guard; _worker = worker;
        _announce = announce ?? (_ => { }); _log = log ?? (_ => { });
        _reader = new OmReader(invoker);
    }

    public int QueuedWrites => _pendingWrites.Count;

    // ------------------------------------------------------------------ exécution
    private async Task WaitNotBusy(CancellationToken ct)
    {
        var start = DateTime.UtcNow;
        while (true)
        {
            var b = await _worker.Run(_guard, ct).ConfigureAwait(false);
            if (b != _lastBusy) { _lastBusy = b; BusyChanged?.Invoke(b); }
            if (b == HostBusyReason.None) return;
            if (DateTime.UtcNow - start > TimeSpan.FromMinutes(10)) throw new TimeoutException("hôte occupé : " + b);
            await Task.Delay(BusyPoll, ct).ConfigureAwait(false);
        }
    }

    private Task<T> Exec<T>(Func<object, object, T> f, CancellationToken ct) => _worker.Run(() =>
    {
        var start = DateTime.UtcNow; var delay = 50;
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                var app = _app();
                var pres = _reader.FindPresentation(app, _presentation()) ?? throw new InvalidOperationException("présentation introuvable dans l'hôte");
                try { return f(app, pres); } finally { _c.Release(pres); }
            }
            catch (Exception e) when ((e.HResult == RpcCallRejected || e.HResult == RpcServerCallRetryLater || e.InnerException?.HResult is RpcCallRejected or RpcServerCallRetryLater)
                                      && DateTime.UtcNow - start < GiveUpAfter)
            {
                Thread.Sleep(delay); delay = Math.Min(800, delay * 2);
            }
        }
    }, ct);

    private async Task<T> Guarded<T>(Func<object, object, T> f, CancellationToken ct)
    {
        await WaitNotBusy(ct).ConfigureAwait(false);
        return await Exec(f, ct).ConfigureAwait(false);
    }

    // ------------------------------------------------------------------ IHostSession
    public Task<OmSnapshot> ReadAsync(IReadOnlyCollection<long>? slideIds = null, CancellationToken ct = default) =>
        Guarded((app, pres) => _reader.Read(app, pres, slideIds, ct), ct);

    public Task<IReadOnlyList<LightFingerprint>> LightFingerprintsAsync(IReadOnlyCollection<long> slideIds, CancellationToken ct = default) =>
        Guarded<IReadOnlyList<LightFingerprint>>((_, pres) => slideIds.Select(id => _reader.Light(pres, id)).ToList(), ct);

    /// <summary>La présentation est-elle enregistrée (copie disque possible, N3-a) ?</summary>
    public Task<bool> IsSavedAsync(CancellationToken ct = default) =>
        Guarded((_, pres) => Convert.ToInt32(_c.Get(pres, "Saved"), CultureInfo.InvariantCulture) != 0, ct);

    // ------------------------------------------------------------------ IHostExport
    private object Slide(object pres, long id) => _c.Call(_c.Get(pres, "Slides")!, "FindBySlideID", (int)id)!;
    private object? Shape(object slide, int shapeId)
    {
        var shapes = _c.Get(slide, "Shapes")!;
        var n = Convert.ToInt32(_c.Get(shapes, "Count"), CultureInfo.InvariantCulture);
        for (var i = 1; i <= n; i++)
        {
            var s = _c.Call(shapes, "Item", i)!;
            if (Convert.ToInt32(_c.Get(s, "Id"), CultureInfo.InvariantCulture) == shapeId) return s;
            _c.Release(s);
        }
        return null;
    }

    public Task<WriteResult> ExportSlideAsync(long slideId, string pngPath, int widthPx, CancellationToken ct = default) =>
        Guarded((_, pres) =>
        {
            var setup = _c.Get(pres, "PageSetup")!;
            var w = Convert.ToDouble(_c.Get(setup, "SlideWidth"), CultureInfo.InvariantCulture);
            var h = Convert.ToDouble(_c.Get(setup, "SlideHeight"), CultureInfo.InvariantCulture);
            var s = Slide(pres, slideId);
            _c.Call(s, "Export", pngPath, "PNG", widthPx, (int)Math.Round(widthPx * h / Math.Max(1, w)));
            _c.Release(s);
            return new WriteResult(WriteStatus.Written);
        }, ct);

    public Task<WriteResult> ExportShapeAsync(long slideId, int shapeId, string path, bool svg, CancellationToken ct = default) =>
        Guarded((_, pres) =>
        {
            if (svg) return new WriteResult(WriteStatus.Refused, "svgNotSupportedByThisBuild");
            var s = Slide(pres, slideId);
            var sh = Shape(s, shapeId);
            if (sh == null) return new WriteResult(WriteStatus.Refused, "shapeNotFound");
            _c.Call(sh, "Export", path, 2 /* ppShapeFormatPNG */);
            _c.Release(sh); _c.Release(s);
            return new WriteResult(WriteStatus.Written);
        }, ct);

    /// <summary>N3-b (§1.9) : seulement sur action explicite de l'auteur ; durée journalisée.</summary>
    public Task<WriteResult> SaveCopyAsAsync(string path, CancellationToken ct = default) =>
        Guarded((_, pres) =>
        {
            var t0 = DateTime.UtcNow;
            _c.Call(pres, "SaveCopyAs", path);
            _log("SaveCopyAs " + (DateTime.UtcNow - t0).TotalMilliseconds.ToString("0", CultureInfo.InvariantCulture) + " ms");
            return new WriteResult(WriteStatus.Written);
        }, ct);

    public async Task<WriteResult> CreateVideoAsync(VideoRequest r, CancellationToken ct = default)
    {
        if (string.Equals(Path.GetFullPath(r.WorkCopy), SafeFull(_presentation()), StringComparison.OrdinalIgnoreCase))
            return new WriteResult(WriteStatus.Refused, "authorPresentation"); // garde-fou : jamais sur l'original
        await WaitNotBusy(ct).ConfigureAwait(false);
        var temp = await _worker.Run(() => OpenTemp(r), ct).ConfigureAwait(false);
        try
        {
            while (true)
            {
                await Task.Delay(VideoPoll, CancellationToken.None).ConfigureAwait(false);
                // §1.10 : un rendu lancé n'est pas interrompu ; l'annulation est appliquée à la fin (résultat ignoré).
                var st = await _worker.Run(() => Convert.ToInt32(_c.Get(temp, "CreateVideoStatus"), CultureInfo.InvariantCulture), CancellationToken.None).ConfigureAwait(false);
                if (st == 3) { ct.ThrowIfCancellationRequested(); return new WriteResult(WriteStatus.Written); } // ppMediaTaskStatusDone
                if (st == 4) return new WriteResult(WriteStatus.Refused, "createVideoFailed");                   // ppMediaTaskStatusFailed
            }
        }
        finally
        {
            await _worker.Run(() => { try { _c.Set(temp, "Saved", -1); _c.Call(temp, "Close"); } finally { _c.Release(temp); } return 0; }, CancellationToken.None).ConfigureAwait(false);
        }
    }

    public TimeSpan VideoPoll { get; init; } = TimeSpan.FromMilliseconds(500);
    private static string SafeFull(string p) { try { return Path.GetFullPath(p); } catch (ArgumentException) { return p; } }

    private object OpenTemp(VideoRequest r)
    {
        // Open(FileName, ReadOnly = non, Untitled = non, WithWindow = non)
        var temp = _c.Call(_c.Get(_app(), "Presentations")!, "Open", r.WorkCopy, 0, 0, 0)!;
        try
        {
            var slides = _c.Get(temp, "Slides")!;
            for (var i = Convert.ToInt32(_c.Get(slides, "Count"), CultureInfo.InvariantCulture); i >= 1; i--)
            {
                var s = _c.Call(slides, "Item", i)!;
                if (Convert.ToInt64(_c.Get(s, "SlideID"), CultureInfo.InvariantCulture) != r.SlideId) { _c.Call(s, "Delete"); _c.Release(s); continue; }
                if (r.BackgroundRgb is { } rgb)
                {
                    _c.Set(s, "FollowMasterBackground", 0);
                    _c.Set(s, "DisplayMasterShapes", 0);
                    var fill = _c.Get(_c.Get(s, "Background")!, "Fill")!;
                    _c.Call(fill, "Solid");
                    _c.Set(_c.Get(fill, "ForeColor")!, "RGB", rgb);
                }
                if (r.IsolateShapeId is { } keep)
                {
                    var shapes = _c.Get(s, "Shapes")!;
                    for (var k = Convert.ToInt32(_c.Get(shapes, "Count"), CultureInfo.InvariantCulture); k >= 1; k--)
                    {
                        var sh = _c.Call(shapes, "Item", k)!;
                        if (Convert.ToInt32(_c.Get(sh, "Id"), CultureInfo.InvariantCulture) != keep) _c.Set(sh, "Visible", 0);
                        _c.Release(sh);
                    }
                }
                _c.Release(s);
            }
            _c.Call(temp, "CreateVideo", r.Mp4Path, -1, 5, r.Height, r.Fps, 100);
            return temp;
        }
        catch { try { _c.Set(temp, "Saved", -1); _c.Call(temp, "Close"); } catch (Exception e) when (e is not OutOfMemoryException) { } throw; }
    }

    // ------------------------------------------------------------------ IHostCommands
    public Task<WriteResult> GotoSlideAsync(long slideId, CancellationToken ct = default) =>
        Guarded((app, pres) =>
        {
            var s = Slide(pres, slideId);
            var index = Convert.ToInt32(_c.Get(s, "SlideIndex"), CultureInfo.InvariantCulture);
            _c.Call(_c.Get(_c.Get(app, "ActiveWindow")!, "View")!, "GotoSlide", index);
            _c.Release(s);
            return new WriteResult(WriteStatus.Written);
        }, ct);

    public async Task<WriteResult> SelectShapeAsync(long slideId, int shapeId, CancellationToken ct = default)
    {
        var r = await GotoSlideAsync(slideId, ct).ConfigureAwait(false);
        if (r.Status != WriteStatus.Written) return r;
        return await Guarded((_, pres) =>
        {
            var s = Slide(pres, slideId); var sh = Shape(s, shapeId);
            if (sh == null) return new WriteResult(WriteStatus.Refused, "shapeNotFound");
            _c.Call(sh, "Select"); _c.Release(sh); _c.Release(s);
            return new WriteResult(WriteStatus.Written);
        }, ct).ConfigureAwait(false);
    }

    // ------------------------------------------------------------------ IHostWrites
    private async Task<WriteResult> Write(string kind, long? slideId, int? shapeId, Action<object, object> action, CancellationToken ct)
    {
        var busy = await _worker.Run(_guard, ct).ConfigureAwait(false);
        if (busy != HostBusyReason.None)
        {
            // Mise en file : exécutée quand la garde se libère, puis annoncée (F-182).
            _pendingWrites.Enqueue(async c => { var r = await DoWrite(kind, slideId, shapeId, action, c).ConfigureAwait(false); _announce(new HostWriteAnnouncement(kind, slideId, shapeId, r.Status, r.Reason)); });
            _ = DrainLater(ct);
            var q = new WriteResult(WriteStatus.Queued, busy.ToString());
            _announce(new HostWriteAnnouncement(kind, slideId, shapeId, q.Status, q.Reason));
            return q;
        }
        var res = await DoWrite(kind, slideId, shapeId, action, ct).ConfigureAwait(false);
        _announce(new HostWriteAnnouncement(kind, slideId, shapeId, res.Status, res.Reason));
        return res;
    }

    private Task<WriteResult> DoWrite(string kind, long? slideId, int? shapeId, Action<object, object> action, CancellationToken ct) =>
        Exec((app, pres) =>
        {
            if (Convert.ToInt32(_c.Get(pres, "ReadOnly"), CultureInfo.InvariantCulture) != 0) return new WriteResult(WriteStatus.Refused, "readOnly");
            try { _c.Call(app, "StartNewUndoEntry"); } catch (Exception e) when (e is not OperationCanceledException) { } // builds anciens : pas de regroupement
            action(app, pres);
            _log("écriture " + kind);
            return new WriteResult(WriteStatus.Written);
        }, ct);

    private async Task DrainLater(CancellationToken ct)
    {
        if (Interlocked.Exchange(ref _draining, 1) == 1) return;
        try
        {
            await WaitNotBusy(ct).ConfigureAwait(false);
            while (_pendingWrites.TryDequeue(out var w)) await w(ct).ConfigureAwait(false);
        }
        finally { Interlocked.Exchange(ref _draining, 0); }
    }

    public const string ProjectNamespace = "urn:loriot:project:1";

    public Task<WriteResult> WriteCustomXmlPartAsync(string xml, CancellationToken ct = default) =>
        Write("customXmlPart", null, null, (_, pres) =>
        {
            var parts = _c.Get(pres, "CustomXMLParts")!;
            var n = Convert.ToInt32(_c.Get(parts, "Count"), CultureInfo.InvariantCulture);
            for (var i = n; i >= 1; i--)
            {
                var p = _c.Call(parts, "Item", i)!;
                if ((string?)_c.Get(p, "NamespaceURI") == ProjectNamespace) _c.Call(p, "Delete");
                _c.Release(p);
            }
            _c.Call(parts, "Add", xml);
        }, ct);

    public Task<WriteResult> SetNotesAsync(long slideId, string text, CancellationToken ct = default) =>
        Write("notes", slideId, null, (_, pres) =>
        {
            var s = Slide(pres, slideId);
            var ph = _c.Call(_c.Get(_c.Get(s, "NotesPage")!, "Shapes")!, "Placeholders", 2)!;
            _c.Set(_c.Get(_c.Get(ph, "TextFrame")!, "TextRange")!, "Text", text);
        }, ct);

    public const string VideoTag = "OMEGIAVIDEO"; private const string FormerVideoTag = "EAPSILONVIDEO";   // nom porté jusqu'à la version 0.34.0
    private string TagOf(object shape) { var t = _c.Get(shape, "Tags")!; return (string?)_c.Call(t, "Item", VideoTag) is { Length: > 0 } x ? x : (string?)_c.Call(t, "Item", FormerVideoTag) ?? ""; }
    private List<object> Tagged(object slide, string? project)
    {
        var l = new List<object>(); var shapes = _c.Get(slide, "Shapes")!; var n = Convert.ToInt32(_c.Get(shapes, "Count"), CultureInfo.InvariantCulture);
        for (var i = 1; i <= n; i++) { var s = _c.Call(shapes, "Item", i)!; var t = TagOf(s); if (t.Length > 0 && (project == null || string.Equals(t, project, StringComparison.OrdinalIgnoreCase))) l.Add(s); else _c.Release(s); }
        return l;
    }
    public Task<string?> VideoTagAsync(long slideId, CancellationToken ct = default) => Guarded<string?>((_, pres) => { var s = Tagged(Slide(pres, slideId), null).FirstOrDefault(); return s == null ? null : TagOf(s); }, ct);

    private static readonly string[] PlayOptions = { "PlayOnEntry", "HideWhileNotPlaying", "LoopUntilStopped", "RewindMovie", "PauseAnimation" }, MediaOptions = { "Muted", "Volume" };
    public async Task<WriteResult> InsertVideoAsync(long slideId, string file, string altText, string projectFile, CancellationToken ct = default)
    {
        await WaitNotBusy(ct).ConfigureAwait(false);   // action explicite de l'auteur : on attend plutôt que de différer
        var r = await DoWrite("insertVideo", slideId, null, (_, pres) =>
        {
            double D(object o, string p) => Convert.ToDouble(_c.Get(o, p), CultureInfo.InvariantCulture); void Try(Action a) { try { a(); } catch (Exception e) when (e is not OperationCanceledException) { } }
            var slide = Slide(pres, slideId); var old = Tagged(slide, projectFile).FirstOrDefault(); var shapes = _c.Get(slide, "Shapes")!; var page = _c.Get(pres, "PageSetup")!; double W = D(page, "SlideWidth"), H = D(page, "SlideHeight");
            var s = _c.Call(shapes, "AddMediaObject2", file, 0 /* incorporée */, -1, 0f, 0f, -1f, -1f)!; double w = D(s, "Width"), h = D(s, "Height"), bw = old == null ? W * 0.8 : D(old, "Width"), bh = old == null ? H * 0.8 : D(old, "Height"), k = Math.Min(bw / Math.Max(1, w), bh / Math.Max(1, h)), cx = old == null ? W / 2 : D(old, "Left") + bw / 2, cy = old == null ? H / 2 : D(old, "Top") + bh / 2;
            _c.Set(s, "Width", (float)(w * k)); _c.Set(s, "Height", (float)(h * k)); _c.Set(s, "Left", (float)(cx - w * k / 2)); _c.Set(s, "Top", (float)(cy - h * k / 2)); _c.Call(_c.Get(s, "Tags")!, "Add", VideoTag, projectFile);
            if (old == null) { Try(() => _c.Set(s, "AlternativeText", altText)); return; }
            Try(() => _c.Set(s, "Name", _c.Get(old, "Name")!)); Try(() => _c.Set(s, "AlternativeText", _c.Get(old, "AlternativeText")!)); Try(() => _c.Set(s, "Rotation", _c.Get(old, "Rotation")!));
            Try(() => { var a = _c.Get(_c.Get(old, "AnimationSettings")!, "PlaySettings")!; var b = _c.Get(_c.Get(s, "AnimationSettings")!, "PlaySettings")!; foreach (var p in PlayOptions) Try(() => { var v = _c.Get(a, p)!; if (!Equals(v, _c.Get(b, p))) _c.Set(b, p, v); }); });
            Try(() => { var a = _c.Get(old, "MediaFormat")!; var b = _c.Get(s, "MediaFormat")!; foreach (var p in MediaOptions) Try(() => _c.Set(b, p, _c.Get(a, p)!)); });
            _c.Call(old, "Delete");
        }, ct).ConfigureAwait(false);
        _announce(new HostWriteAnnouncement("insertVideo", slideId, null, r.Status, r.Reason)); return r;
    }

    public async Task<(WriteResult Result, int Shape)> InsertPictureAsync(long slideId, string file, string altText, CancellationToken ct = default)
    {
        await WaitNotBusy(ct).ConfigureAwait(false); var id = 0;   // action explicite de l'auteur : on attend plutôt que de différer
        var r = await DoWrite("insertPicture", slideId, null, (_, pres) =>
        {
            double D(object o, string p) => Convert.ToDouble(_c.Get(o, p), CultureInfo.InvariantCulture); var page = _c.Get(pres, "PageSetup")!; double W = D(page, "SlideWidth"), H = D(page, "SlideHeight");
            var all = _c.Get(Slide(pres, slideId), "Shapes")!; var taken = new List<FreeSpot.Box>();
            try
            {
                for (int i = 1, n = Convert.ToInt32(_c.Get(all, "Count"), CultureInfo.InvariantCulture); i <= n; i++)
                {
                    var o = _c.Call(all, "Item", i)!; object? words = null; try { if (Convert.ToInt32(_c.Get(o, "HasTextFrame"), CultureInfo.InvariantCulture) != 0) words = _c.Get(o, "TextFrame"); } catch (Exception e) when (e is not OperationCanceledException) { }
                    if (words == null) { taken.Add(new(D(o, "Left"), D(o, "Top"), D(o, "Width"), D(o, "Height"))); continue; }
                    // un texte n'occupe que ses lignes ; un espace réservé vide n'occupe rien
                    if (Convert.ToInt32(_c.Get(words, "HasText"), CultureInfo.InvariantCulture) == 0) continue; var t = _c.Get(words, "TextRange")!; taken.Add(new(D(t, "BoundLeft"), D(t, "BoundTop"), D(t, "BoundWidth"), D(t, "BoundHeight")));
                }
            }
            catch (Exception e) when (e is not OperationCanceledException) { taken.Clear(); }
            var s = _c.Call(all, "AddPicture", file, 0 /* incorporée */, -1, 0f, 0f, -1f, -1f)!; var z = FreeSpot.Find(W, H, D(s, "Width"), D(s, "Height"), taken);
            _c.Set(s, "LockAspectRatio", -1); _c.Set(s, "Width", (float)z.W); _c.Set(s, "Height", (float)z.H); _c.Set(s, "Left", (float)z.X); _c.Set(s, "Top", (float)z.Y); _c.Set(s, "AlternativeText", altText); id = Convert.ToInt32(_c.Get(s, "Id"), CultureInfo.InvariantCulture);
        }, ct).ConfigureAwait(false);
        _announce(new HostWriteAnnouncement("insertPicture", slideId, null, r.Status, r.Reason)); return (r, id);
    }

    public Task<WriteResult> SetAltTextAsync(long slideId, int shapeId, string text, CancellationToken ct = default) =>
        Write("altText", slideId, shapeId, (_, pres) =>
        {
            var sh = Shape(Slide(pres, slideId), shapeId) ?? throw new InvalidOperationException("forme introuvable");
            _c.Set(sh, "AlternativeText", text);
        }, ct);

    public Task<WriteResult> SetDecorativeAsync(long slideId, int shapeId, bool decorative, CancellationToken ct = default) =>
        Write("decorative", slideId, shapeId, (_, pres) =>
        {
            var sh = Shape(Slide(pres, slideId), shapeId) ?? throw new InvalidOperationException("forme introuvable");
            _c.Set(sh, "Decorative", decorative ? -1 : 0);
        }, ct);

    public Task<long?> InsertSlideAfterAsync(long slideId, string title, CancellationToken ct = default) => InsertSlide(slideId, title, null, "", ct);
    public Task<long?> InsertContentSlideAsync(long slideId, string title, IReadOnlyList<string> bullets, string notes, CancellationToken ct = default) => InsertSlide(slideId, title, bullets, notes, ct);
    private async Task<long?> InsertSlide(long slideId, string title, IReadOnlyList<string>? bullets, string notes, CancellationToken ct)
    {
        await WaitNotBusy(ct).ConfigureAwait(false);   // action explicite de l'auteur : on attend plutôt que de différer
        long? id = null;
        var r = await DoWrite("insertSlide", slideId, null, (_, pres) =>
        {
            var before = Slide(pres, slideId);
            var index = Convert.ToInt32(_c.Get(before, "SlideIndex"), CultureInfo.InvariantCulture); _c.Release(before);
            var s = _c.Call(_c.Get(pres, "Slides")!, "Add", index + 1, bullets == null ? 11 /* ppLayoutTitleOnly */ : 2 /* ppLayoutText */)!;
            id = Convert.ToInt64(_c.Get(s, "SlideID"), CultureInfo.InvariantCulture);
            var shapes = _c.Get(s, "Shapes")!;
            if (Convert.ToInt32(_c.Get(shapes, "HasTitle"), CultureInfo.InvariantCulture) != 0)
                _c.Set(_c.Get(_c.Get(_c.Get(shapes, "Title")!, "TextFrame")!, "TextRange")!, "Text", title);
            if (bullets != null)
            {
                object Range(object ph) => _c.Get(_c.Get(ph, "TextFrame")!, "TextRange")!;
                if (bullets.Count > 0) _c.Set(Range(_c.Call(shapes, "Placeholders", 2)!), "Text", string.Join("\r", bullets));
                if (notes.Length > 0) _c.Set(Range(_c.Call(_c.Get(_c.Get(s, "NotesPage")!, "Shapes")!, "Placeholders", 2)!), "Text", notes.Replace("\n", "\r"));
            }
            _c.Release(s);
        }, ct).ConfigureAwait(false);
        _announce(new HostWriteAnnouncement("insertSlide", id, null, r.Status, r.Reason));
        return r.Status == WriteStatus.Written ? id : null;
    }

    public void Dispose() => _worker.Dispose();
}
