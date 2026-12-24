using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Whisper.net;

namespace Loriot.App;

/// <summary>Modèle de transcription (F-169) ; empreinte fixée ici : un fichier différent est refusé.</summary>
public sealed record SpeechModel(string Id, string File, long Size, string Sha256, double Cost);

/// <summary>
/// Transcription de la voix sur l'ordinateur de l'auteur (F-169). Le seul accès à Internet est le téléchargement d'un modèle,
/// demandé par un clic ; aucun son n'est envoyé.
/// </summary>
public sealed class Transcriber(string root, HttpMessageHandler? handler = null)
{
    public const string Source = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/"; public const int Rate = 16000;
    /// <summary>`Cost` : secondes de calcul par seconde de son sur deux cœurs (mesuré).</summary>
    public static readonly SpeechModel[] Models =
    {
        new("base", "ggml-base-q5_1.bin", 59_707_625, "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898", 0.13),
        new("small", "ggml-small-q5_1.bin", 190_085_487, "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb", 0.56),
        new("turbo", "ggml-large-v3-turbo-q5_0.bin", 574_041_195, "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2", 2.4),
    };
    public string PathOf(SpeechModel m) => Path.Combine(root, "modeles-voix", m.File);
    public bool Has(SpeechModel m) => new FileInfo(PathOf(m)) is { Exists: true } f && f.Length == m.Size;
    private static int Threads => Math.Clamp(Environment.ProcessorCount / 2, 2, 8);
    private string Speeds => Path.Combine(root, "modeles-voix", "vitesse.json");
    /// <summary>Durée de calcul attendue : celle constatée la dernière fois avec ce modèle, sinon une estimation.</summary>
    public double Expected(SpeechModel m, double seconds) { try { if (File.Exists(Speeds) && (double?)JsonNode.Parse(File.ReadAllText(Speeds))?[m.Id] is > 0 and var k) return k * Window(seconds); } catch (Exception e) when (e is IOException or System.Text.Json.JsonException or InvalidOperationException or FormatException) { } return m.Cost * 2 / Threads * Window(seconds); }
    /// <summary>Le moteur lit le son par tranches de 30 secondes : un son plus court coûte une tranche entière.</summary>
    private static double Window(double s) => s <= 0 ? 0 : Math.Max(30, s);
    /// <summary>Moteur réellement chargé : « Vulkan » (carte graphique) ou « Cpu ».</summary>
    public static string Engine => Whisper.net.LibraryLoader.RuntimeOptions.LoadedLibrary?.ToString() ?? "";
    private void Learn(SpeechModel m, double k) { try { var o = File.Exists(Speeds) ? JsonNode.Parse(File.ReadAllText(Speeds)) as JsonObject ?? new() : new JsonObject(); o[m.Id] = Math.Round(k, 3); File.WriteAllText(Speeds, o.ToJsonString()); } catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Text.Json.JsonException) { } }

    public async Task Download(SpeechModel m, Action<long>? progress, CancellationToken ct)
    {
        if (Has(m)) return; var to = PathOf(m); Directory.CreateDirectory(Path.GetDirectoryName(to)!); if (new DriveInfo(Path.GetPathRoot(Path.GetFullPath(to))!).AvailableFreeSpace < m.Size + 200_000_000) throw new IOException("disque"); var part = to + ".part";
        try
        {
            using var http = new HttpClient(handler ?? new SocketsHttpHandler { UseCookies = false, ConnectTimeout = TimeSpan.FromSeconds(20) }, handler == null) { Timeout = Timeout.InfiniteTimeSpan }; using var r = await http.GetAsync(Source + m.File, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false); r.EnsureSuccessStatusCode();
            using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256); long n = 0, said = 0;
            await using (var from = await r.Content.ReadAsStreamAsync(ct).ConfigureAwait(false)) await using (var f = File.Create(part))
            {
                var b = new byte[1 << 17]; int k; while ((k = await from.ReadAsync(b, ct).AsTask().WaitAsync(TimeSpan.FromSeconds(60), ct).ConfigureAwait(false)) > 0) { await f.WriteAsync(b.AsMemory(0, k), ct).ConfigureAwait(false); hash.AppendData(b, 0, k); n += k; if (n > m.Size) break; if (n - said > 1_000_000) { said = n; progress?.Invoke(n); } }
            }
            if (n != m.Size || !System.Convert.ToHexString(hash.GetHashAndReset()).Equals(m.Sha256, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("empreinte"); File.Move(part, to, true); progress?.Invoke(n);
        }
        finally { try { if (File.Exists(part)) File.Delete(part); } catch (IOException) { } }
    }

    public sealed record Word(string Text, int Start, int End);
    /// <summary>Mots entendus, en millisecondes. `lang` « auto » : langue reconnue sur les premières secondes.</summary>
    public async Task<List<Word>> Run(SpeechModel m, float[] x, string lang, Action<int>? progress, CancellationToken ct)
    {
        var o = new List<Word>(); if (x.Length < Rate / 4) return o; var watch = System.Diagnostics.Stopwatch.StartNew();
        await Task.Run(async () =>
        {
            using var f = WhisperFactory.FromPath(PathOf(m)); await using var p = f.CreateBuilder().WithLanguage(lang).WithThreads(Threads).WithTokenTimestamps().SplitOnWord().WithMaxSegmentLength(1).WithProgressHandler(k => progress?.Invoke(k)).Build();
            await foreach (var s in p.ProcessAsync(x, ct).ConfigureAwait(false))
            {
                var t = s.Text.Trim(); int a = (int)s.Start.TotalMilliseconds, b = (int)s.End.TotalMilliseconds; if (t.Length == 0 || t[0] is '[' or '*' or '♪' or '(' && t.EndsWith(')')) continue; if (Silent(x, a, b)) continue;   // sur un silence, ces modèles inventent
                if (o.Count > 0 && (t.All(c => !char.IsLetterOrDigit(c)) || t[0] is '-' or '\'' or '’' && s.Text[0] != ' ')) o[^1] = o[^1] with { Text = o[^1].Text + (t is "?" or "!" or ":" or ";" or "»" ? " " : "") + t, End = Math.Max(b, o[^1].End) }; else o.Add(new(t, a, b));
            }
        }, ct).ConfigureAwait(false);
        if (x.Length > 20 * Rate) Learn(m, watch.Elapsed.TotalSeconds / Window(x.Length / (double)Rate)); return o;
    }
    private static bool Silent(float[] x, int a, int b) { var i = Math.Clamp((a - 300) * (Rate / 1000), 0, x.Length); var k = Math.Clamp((b + 300) * (Rate / 1000), i, x.Length); for (; i < k; i++) if (Math.Abs(x[i]) > 0.004f) return false; return true; }
    /// <summary>Son 16 bits, 16 kHz, une voie.</summary>
    public static float[] Pcm(byte[] b) { var x = new float[b.Length / 2]; for (var i = 0; i < x.Length; i++) x[i] = BitConverter.ToInt16(b, 2 * i) / 32768f; return x; }
}
