using System.Diagnostics;
using System.IO.Compression;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json.Nodes;
using HPPH;
using StableDiffusion.NET;

namespace Loriot.App.Ai;

/// <summary>Demande d'image ; `Seed` : même graine, même image.</summary>
public sealed record PaintJob(string Prompt, int Width, int Height, long Seed, string Out)
{
    public JsonObject ToJson() => new() { ["prompt"] = Prompt, ["w"] = Width, ["h"] = Height, ["seed"] = Seed, ["out"] = Out };
    public static PaintJob From(JsonObject o) => new((string)o["prompt"]!, (int)o["w"]!, (int)o["h"]!, (long)o["seed"]!, (string)o["out"]!);
}

/// <summary>
/// Création d'images sur l'ordinateur de l'auteur (F-163, I-51) : modèle Z-Image Turbo (Apache 2.0), moteur stable-diffusion.cpp (MIT)
/// sur la carte graphique. Le calcul a lieu dans un processus à part : une panne du pilote graphique n'emporte pas l'application.
/// </summary>
public static class Painter
{
    public const string Model = "Z-Image Turbo"; public const int Steps = 8; private const string Hub = "https://huggingface.co/";
    public static readonly ModelFile[] Files =
    {
        new(Hub + "leejet/Z-Image-Turbo-GGUF/resolve/main/z_image_turbo-Q4_K.gguf", "z_image_turbo-Q4_K.gguf", 3_864_250_304, "14b375ab4f226bc5378f68f37e899ef3c2242b8541e61e2bc1aff40976086fbd"),
        new(Hub + "unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf", "Qwen3-4B-Q4_K_M.gguf", 2_497_281_312, "f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a"),
        new(Hub + "Comfy-Org/z_image_turbo/resolve/main/split_files/vae/ae.safetensors", "ae.safetensors", 335_304_388, "afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38"),
    };
    public static long Size => Files.Sum(f => f.Size);
    /// <summary>Mémoire graphique au-dessous de laquelle le modèle local n'est pas proposé.</summary>
    public const long Vram = 5_500_000_000;
    public static readonly Dictionary<string, (int W, int H)> Shapes = new() { ["wide"] = (1024, 576), ["photo"] = (1024, 768), ["square"] = (896, 896), ["tall"] = (576, 1024) };
    public static readonly Dictionary<string, string> Styles = new()
    {
        ["none"] = "", ["flat"] = "Style : flat vector illustration of the complete scene with its setting, whole subjects in frame, soft colours, clean shapes.", ["photo"] = "Style : realistic photograph, natural light, sharp focus.", ["water"] = "Style : delicate watercolour painting on white paper.", ["line"] = "Style : simple black line drawing on a plain white background, no shading.", ["soft3d"] = "Style : soft 3D render, rounded shapes, matte materials, light background.",
    };
    public static string Full(string prompt, string style) => (prompt.Trim() + "\n" + Styles.GetValueOrDefault(style, "")).Trim();

    /// <summary>Processus de calcul : une demande JSON sur l'entrée, une ligne JSON par événement sur la sortie.</summary>
    public static int Work(string dir, TextReader input, TextWriter output, string? library)
    {
        var gate = new object(); void Say(JsonObject o) { lock (gate) { output.WriteLine(o.ToJsonString()); output.Flush(); } } string last = "";
        try
        {
            var j = PaintJob.From((JsonObject)JsonNode.Parse(input.ReadLine() ?? "")!); var watch = Stopwatch.StartNew(); if (library != null && !StableDiffusionCpp.LoadNativeLibrary(library)) { Say(new() { ["error"] = "library" }); return 2; }
            string At(int i) => new ModelStore(dir).PathOf(Files[i]); StableDiffusionCpp.InitializeEvents(); StableDiffusionCpp.Log += (_, a) => { if (a.Level.ToString() is "Error" or "Warn") last = a.Text.Trim(); }; StableDiffusionCpp.Progress += (_, a) => { if (a.Steps == Steps) Say(new() { ["step"] = a.Step }); }; Say(new() { ["step"] = 0 });
            var p = DiffusionModelParameter.Create().WithDiffusionModelPath(At(0)).WithLLMPath(At(1)).WithVae(At(2)).WithMultithreading().WithVaeDecodeOnly().WithImmediatelyFreedParams().WithOffloadedParamsToCPU().WithDiffusionFlashAttention(); p.EnableMmap = true; using var m = new DiffusionModel(p);
            var im = m.GenerateImage(ImageGenerationParameter.TextToImage(j.Prompt).WithSize(j.Width, j.Height).WithCfg(1f).WithSampler(Sampler.Euler).WithSteps(Steps).WithSeed(j.Seed)); if (im == null) { Say(new() { ["error"] = "engine", ["detail"] = last }); return 3; }
            File.WriteAllBytes(j.Out, Png(im.Width, im.Height, im.ToRawArray())); Say(new() { ["done"] = true, ["ms"] = watch.ElapsedMilliseconds }); return 0;
        }
        catch (Exception e) when (e is not OutOfMemoryException) { Say(new() { ["error"] = "engine", ["detail"] = last.Length > 0 ? last : e.Message }); return 1; }
    }

    /// <summary>Lance le calcul dans un processus à part et suit son avancement ; l'annulation arrête ce processus.</summary>
    public static async Task Run(ProcessStartInfo i, PaintJob j, Action<int>? step, CancellationToken ct)
    {
        i.UseShellExecute = false; i.CreateNoWindow = true; i.RedirectStandardInput = i.RedirectStandardOutput = i.RedirectStandardError = true; i.StandardInputEncoding = new UTF8Encoding(false); i.StandardOutputEncoding = Encoding.UTF8;
        using var p = Process.Start(i) ?? throw new AiException("paint", ""); using var stop = ct.Register(() => { try { p.Kill(true); } catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception) { } }); p.ErrorDataReceived += (_, _) => { }; p.BeginErrorReadLine(); var ok = false; string? bad = null;
        try { await p.StandardInput.WriteLineAsync(j.ToJson().ToJsonString()).ConfigureAwait(false); p.StandardInput.Close(); } catch (IOException) { }
        while (await p.StandardOutput.ReadLineAsync(CancellationToken.None).ConfigureAwait(false) is { } l) { if (!l.StartsWith('{')) continue; JsonObject? o; try { o = JsonNode.Parse(l) as JsonObject; } catch (System.Text.Json.JsonException) { continue; } if ((int?)o?["step"] is { } s) step?.Invoke(s); else if ((bool?)o?["done"] == true) ok = true; else if ((string?)o?["error"] is { } e) bad = (string?)o["detail"] ?? e; }
        await p.WaitForExitAsync(CancellationToken.None).ConfigureAwait(false); ct.ThrowIfCancellationRequested(); if (!ok || !File.Exists(j.Out)) throw new AiException("paint", bad ?? "code " + p.ExitCode);
    }

    // ------------------------------------------------------------------ PNG, avec mention de l'origine
    private const string Xmp = "<x:xmpmeta xmlns:x=\"adobe:ns:meta/\"><rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\"><rdf:Description rdf:about=\"\" xmlns:Iptc4xmpExt=\"http://iptc.org/std/Iptc4xmpExt/2008-02-29/\" Iptc4xmpExt:DigitalSourceType=\"http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia\"/></rdf:RDF></x:xmpmeta>";
    public static byte[] Png(int w, int h, byte[] rgb)
    {
        using var o = new MemoryStream(); o.Write(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }); var head = new byte[13]; Be(head, 0, (uint)w); Be(head, 4, (uint)h); head[8] = 8; head[9] = 2; Chunk(o, "IHDR", head);
        using var z = new MemoryStream(); using (var d = new ZLibStream(z, CompressionLevel.Optimal, true)) { var row = new byte[w * 3 + 1]; row[0] = 1; for (var y = 0; y < h; y++) { for (var x = 0; x < w * 3; x++) row[x + 1] = (byte)(rgb[y * w * 3 + x] - (x >= 3 ? rgb[y * w * 3 + x - 3] : 0)); d.Write(row); } } Chunk(o, "IDAT", z.ToArray()); Chunk(o, "IEND", Array.Empty<byte>()); return Marked(o.ToArray());
    }
    /// <summary>Ajoute à un PNG la mention « créée par une IA » (métadonnée normalisée) ; un autre format est rendu tel quel.</summary>
    public static byte[] Marked(byte[] png)
    {
        if (png.Length < 33 || png[0] != 137 || png[1] != 80 || png.AsSpan().IndexOf("XML:com.adobe.xmp"u8) >= 0) return png; using var o = new MemoryStream(); o.Write(png, 0, 33); Chunk(o, "iTXt", Encoding.UTF8.GetBytes("XML:com.adobe.xmp\0\0\0\0\0" + Xmp)); o.Write(png, 33, png.Length - 33); return o.ToArray();
    }
    private static void Be(byte[] b, int i, uint v) { b[i] = (byte)(v >> 24); b[i + 1] = (byte)(v >> 16); b[i + 2] = (byte)(v >> 8); b[i + 3] = (byte)v; }
    private static void Chunk(Stream o, string type, byte[] data) { var n = new byte[4]; Be(n, 0, (uint)data.Length); o.Write(n); var t = Encoding.ASCII.GetBytes(type).Concat(data).ToArray(); o.Write(t); var c = 0xffffffffu; foreach (var x in t) { c ^= x; for (var k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xedb88320u ^ (c >> 1) : c >> 1; } Be(n, 0, ~c); o.Write(n); }
}
