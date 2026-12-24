using Loriot.Convert.Fallback;
using Loriot.HostBridge;

namespace Loriot.App;

public enum FallbackState { Queued, Rendering, Done, Failed, Removed }

/// <summary>Décodage d'une vidéo en images RVBA (poste : Media Foundation, non livré en L1 ; tests : images synthétiques).</summary>
public interface IVideoFrameDecoder { IReadOnlyList<Rgba> Decode(string mp4, int maxFrames); }

public sealed class FallbackJob(FallbackRequest request)
{
    public FallbackRequest Request { get; } = request;
    public FallbackState State { get; internal set; } = FallbackState.Queued;
    public string? Reason { get; internal set; }
}

/// <summary>
/// File de repli (§1.10, F-033) : un rendu à la fois, sur une copie jetable ; annuler = retirer de la file ; un rendu déjà
/// lancé va au bout et son résultat est ignoré. Double fond noir puis blanc (I-13), planche de sprites PNG en cache.
/// </summary>
public sealed class FallbackQueue
{
    private readonly IHostExport _export;
    private readonly IVideoFrameDecoder? _decoder;
    private readonly string _cacheDir;
    private readonly List<FallbackJob> _jobs = new();
    private readonly SemaphoreSlim _one = new(1, 1);
    public event Action? Changed;

    public FallbackQueue(IHostExport export, IVideoFrameDecoder? decoder, string cacheDir) { _export = export; _decoder = decoder; _cacheDir = cacheDir; }

    /// <summary>Sans décodeur, aucun rendu n'est demandé : les effets restent « non pris en charge », jamais « repli ».</summary>
    public bool Available => _decoder != null;
    public IReadOnlyList<FallbackJob> Jobs { get { lock (_jobs) return _jobs.ToList(); } }
    public string SheetPath(string key) => Path.Combine(_cacheDir, key + ".png");
    public bool Rendering { get { lock (_jobs) return _jobs.Any(j => j.State == FallbackState.Rendering); } }

    public void Enqueue(IEnumerable<FallbackRequest> requests)
    {
        lock (_jobs)
            foreach (var r in requests)
                if (!File.Exists(SheetPath(r.CacheKey)) && _jobs.All(j => j.Request.CacheKey != r.CacheKey || j.State is FallbackState.Failed or FallbackState.Removed))
                    _jobs.Add(new FallbackJob(r));
        Changed?.Invoke();
    }

    public void Remove(string cacheKey)
    {
        lock (_jobs) foreach (var j in _jobs) if (j.Request.CacheKey == cacheKey && j.State is FallbackState.Queued or FallbackState.Rendering && j.Request.CacheKey == cacheKey) j.State = FallbackState.Removed;
        Changed?.Invoke();
    }

    public async Task RunAsync(string presentationCopy, CancellationToken ct = default)
    {
        if (!Available) return;
        await _one.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            Directory.CreateDirectory(_cacheDir);
            while (true)
            {
                ct.ThrowIfCancellationRequested();
                FallbackJob? job;
                lock (_jobs) { job = _jobs.FirstOrDefault(j => j.State == FallbackState.Queued); if (job != null) job.State = FallbackState.Rendering; }
                if (job == null) return;
                Changed?.Invoke();
                try { await Render(job, presentationCopy, ct).ConfigureAwait(false); }
                catch (Exception e) when (e is not OperationCanceledException) { job.State = FallbackState.Failed; job.Reason = e.GetType().Name; }
                Changed?.Invoke();
            }
        }
        finally { _one.Release(); }
    }

    private async Task Render(FallbackJob job, string source, CancellationToken ct)
    {
        var r = job.Request;
        var slide = long.Parse(r.SlideKey[1..], System.Globalization.CultureInfo.InvariantCulture);
        var at = r.TargetNode.LastIndexOf("/o", StringComparison.Ordinal);
        int? shape = at >= 0 && int.TryParse(r.TargetNode[(at + 2)..], out var id) ? id : null;
        if (shape == null) { job.State = FallbackState.Failed; job.Reason = "transitionNotSupported"; return; } // transition : deux diapositives, lot ultérieur
        var videos = new List<IReadOnlyList<Rgba>>();
        foreach (var (name, rgb) in new[] { ("noir", 0x000000), ("blanc", 0xFFFFFF) })
        {
            var copy = Path.Combine(_cacheDir, r.CacheKey + "-" + name + ".pptx"); var mp4 = Path.ChangeExtension(copy, ".mp4");
            try
            {
                File.Copy(source, copy, true);
                var w = await _export.CreateVideoAsync(new VideoRequest(copy, mp4, slide, shape, rgb, 540, r.Fps), ct).ConfigureAwait(false);
                if (w.Status != WriteStatus.Written) { job.State = FallbackState.Failed; job.Reason = w.Reason; return; }
                videos.Add(_decoder!.Decode(mp4, SpriteSheet.MaxFrames));
            }
            finally { foreach (var f in new[] { copy, mp4 }) try { File.Delete(f); } catch (IOException) { } }
            if (job.State == FallbackState.Removed) return;
        }
        var n = Math.Min(videos[0].Count, videos[1].Count);
        var frames = Enumerable.Range(0, n).Select(i => Matting.FromBlackWhite(videos[0][i], videos[1][i])).ToList();
        var crop = Matting.Bounds(frames);
        if (n == 0 || crop.w == 0) { job.State = FallbackState.Failed; job.Reason = "emptySegment"; return; }
        var (sheet, _) = SpriteSheet.Pack(frames, crop);
        Loriot.Project.AtomicFile.Write(SheetPath(r.CacheKey), Png.Encode(sheet));
        if (job.State != FallbackState.Removed) job.State = FallbackState.Done;
    }
}
