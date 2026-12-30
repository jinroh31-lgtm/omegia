using System.IO;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Text.Json.Nodes;
using Windows.Media.SpeechSynthesis;
using Windows.Storage.Streams;

namespace Loriot.App;

/// <summary>Voix installées dans Windows (F-043) : synthèse sur le poste, aucun envoi.</summary>
internal static class Speech
{
    public static JsonArray Voices()
    {
        try { return new JsonArray(SpeechSynthesizer.AllVoices.Select(v => (JsonNode)new JsonObject { ["id"] = v.Id, ["name"] = v.DisplayName, ["lang"] = v.Language }).ToArray()); }
        catch (Exception e) { Log.Error("voix", e); return new(); }
    }

    /// <summary>Voix compressée en AAC (.m4a) par Windows ; null si le système n'a pas d'encodeur (le WAV est alors gardé).</summary>
    public static async Task<byte[]?> ToM4a(byte[] wav, CancellationToken ct)
    {
        try
        {
            using var src = new InMemoryRandomAccessStream(); await src.WriteAsync(wav.AsBuffer()).AsTask(ct); src.Seek(0); using var dst = new InMemoryRandomAccessStream();
            var p = Windows.Media.MediaProperties.MediaEncodingProfile.CreateM4a(Windows.Media.MediaProperties.AudioEncodingQuality.Medium); p.Audio = Windows.Media.MediaProperties.AudioEncodingProperties.CreateAac(48000, 1, 96000);
            var r = await new Windows.Media.Transcoding.MediaTranscoder().PrepareStreamTranscodeAsync(src, dst, p).AsTask(ct); if (!r.CanTranscode) { Log.Write("aac : " + r.FailureReason); return null; }
            await r.TranscodeAsync().AsTask(ct); if (dst.Size < 100) return null; dst.Seek(0); var b = new Windows.Storage.Streams.Buffer((uint)dst.Size); await dst.ReadAsync(b, (uint)dst.Size, InputStreamOptions.None).AsTask(ct); return b.ToArray();
        }
        catch (Exception e) when (e is not OperationCanceledException) { Log.Error("aac", e); return null; }
    }

    /// <summary>Réécrit la prise de la caméra en MP4 ordinaire (durée et recherche fiables partout) ; l'original est gardé si Windows n'y arrive pas.</summary>
    public static async Task Optimize(string file, CancellationToken ct)
    {
        var tmp = Path.ChangeExtension(file, ".tmp.mp4");
        try
        {
            var src = await Windows.Storage.StorageFile.GetFileFromPathAsync(file).AsTask(ct); var v = (await Windows.Media.MediaProperties.MediaEncodingProfile.CreateFromFileAsync(src).AsTask(ct)).Video; File.WriteAllBytes(tmp, Array.Empty<byte>()); var dst = await Windows.Storage.StorageFile.GetFileFromPathAsync(tmp).AsTask(ct);
            var p = Windows.Media.MediaProperties.MediaEncodingProfile.CreateMp4(Windows.Media.MediaProperties.VideoEncodingQuality.HD720p); p.Audio = null; if (v is { Width: > 0, Height: > 0 }) { p.Video.Width = v.Width & ~1u; p.Video.Height = v.Height & ~1u; p.Video.Bitrate = v.Height > 800 ? 4_000_000u : v.Height > 500 ? 2_000_000u : 1_000_000u; }
            p.Video.FrameRate.Numerator = 30; p.Video.FrameRate.Denominator = 1; var r = await new Windows.Media.Transcoding.MediaTranscoder { HardwareAccelerationEnabled = true }.PrepareFileTranscodeAsync(src, dst, p).AsTask(ct); if (!r.CanTranscode) { Log.Write("caméra : " + r.FailureReason); return; }
            await r.TranscodeAsync().AsTask(ct); if (new FileInfo(tmp).Length > 1000) Loriot.Project.SafeFile.Move(tmp, file);
        }
        catch (Exception e) when (e is not OperationCanceledException) { Log.Error("caméra", e); }
        finally { try { if (File.Exists(tmp)) File.Delete(tmp); } catch (IOException) { } }
    }

    public static async Task<byte[]> Wav(string voiceId, string ssml, CancellationToken ct)
    {
        using var s = new SpeechSynthesizer(); s.Voice = SpeechSynthesizer.AllVoices.First(v => v.Id == voiceId); s.Options.AppendedSilence = SpeechAppendedSilence.Min;
        using var st = await s.SynthesizeSsmlToStreamAsync(ssml).AsTask(ct); var b = new Windows.Storage.Streams.Buffer((uint)st.Size); await st.ReadAsync(b, (uint)st.Size, InputStreamOptions.None).AsTask(ct); return b.ToArray();
    }
}
