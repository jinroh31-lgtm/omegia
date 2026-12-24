// Candidat (capture du module par CDP) et mesures (portables).
// Écart provisoire vis-à-vis du §1.7 : le protocole DevTools passe par un port local éphémère (127.0.0.1,
// `--remote-debugging-port=0`, port lu dans DevToolsActivePort) et non par tube ; le passage au tube
// (`--remote-debugging-pipe`, poignées héritées) est à faire et à vérifier sur le poste (aucune alerte pare-feu attendue
// pour le bouclage local, à constater).
using System.Diagnostics;
using System.Globalization;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Loriot.Bench.Metrics;

namespace Loriot.Bench;

public sealed class Cdp : IAsyncDisposable
{
    readonly ClientWebSocket _ws = new(); int _id; string? _session;
    public static async Task<Cdp> Connect(string wsUrl) { var c = new Cdp(); await c._ws.ConnectAsync(new Uri(wsUrl), CancellationToken.None); return c; }
    public async Task<JsonNode?> Send(string method, JsonObject? p = null, bool browser = false)
    {
        var id = ++_id; var msg = new JsonObject { ["id"] = id, ["method"] = method, ["params"] = p ?? new JsonObject() };
        if (!browser && _session != null) msg["sessionId"] = _session;
        await _ws.SendAsync(Encoding.UTF8.GetBytes(msg.ToJsonString()), WebSocketMessageType.Text, true, CancellationToken.None);
        var buf = new byte[1 << 20];
        while (true)
        {
            using var ms = new MemoryStream(); WebSocketReceiveResult r;
            do { r = await _ws.ReceiveAsync(buf, CancellationToken.None); ms.Write(buf, 0, r.Count); } while (!r.EndOfMessage);
            var n = JsonNode.Parse(ms.ToArray());
            if ((int?)n?["id"] == id) { if (n!["error"] != null) throw new InvalidOperationException($"{method} : {n["error"]!.ToJsonString()}"); return n["result"]; }
        }
    }
    public async Task Attach()
    {
        var t = await Send("Target.createTarget", new JsonObject { ["url"] = "about:blank" }, browser: true);
        var a = await Send("Target.attachToTarget", new JsonObject { ["targetId"] = (string)t!["targetId"]!, ["flatten"] = true }, browser: true);
        _session = (string)a!["sessionId"]!;
    }
    public async Task<JsonNode?> Eval(string expr) => (await Send("Runtime.evaluate", new JsonObject { ["expression"] = expr, ["awaitPromise"] = true, ["returnByValue"] = true }))?["result"]?["value"];
    public async ValueTask DisposeAsync() { try { await _ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "", CancellationToken.None); } catch { } _ws.Dispose(); }
}

public static class Candidate
{
    public static int Run(string runDir, string moduleDir, string browser, int fps) => RunAsync(runDir, moduleDir, browser, fps).GetAwaiter().GetResult();
    static async Task<int> RunAsync(string runDir, string moduleDir, string browser, int fps)
    {
        var manifest = JsonNode.Parse(File.ReadAllText(Path.Combine(runDir, "manifest.json")))!.AsArray();
        var profile = Path.Combine(Path.GetTempPath(), "loriot-bench-profile-" + Environment.ProcessId); Directory.CreateDirectory(profile);
        var psi = new ProcessStartInfo(browser) { UseShellExecute = false };
        foreach (var a in new[] { "--headless=new", "--remote-debugging-port=0", $"--user-data-dir={profile}", "--disable-gpu", "--force-color-profile=srgb", "--font-render-hinting=none", "--hide-scrollbars", "--no-first-run", "--disable-extensions", "about:blank" }) psi.ArgumentList.Add(a);
        using var proc = Process.Start(psi)!;
        try
        {
            var portFile = Path.Combine(profile, "DevToolsActivePort"); var sw = Stopwatch.StartNew();
            while (!File.Exists(portFile) && sw.Elapsed < TimeSpan.FromSeconds(20)) await Task.Delay(100);
            var lines = File.ReadAllLines(portFile);
            await using var cdp = await Cdp.Connect($"ws://127.0.0.1:{lines[0]}{lines[1]}");
            await cdp.Attach();
            await cdp.Send("Emulation.setDeviceMetricsOverride", new JsonObject { ["width"] = 1920, ["height"] = 1080, ["deviceScaleFactor"] = 1, ["mobile"] = false });
            await cdp.Send("Page.enable");
            var url = new Uri(Path.GetFullPath(Path.Combine(moduleDir, "index.html"))).AbsoluteUri + "?bench=banc";
            await cdp.Send("Page.navigate", new JsonObject { ["url"] = url });
            for (int i = 0; i < 200 && (string?)await cdp.Eval("document.body && document.body.dataset.ready") != "1"; i++) await Task.Delay(100);
            var keys = (await cdp.Eval("LRT.get('course').then(c => c.slides.map(s => s.key))"))!.AsArray().Select(k => (string)k!).ToList();
            var versions = await cdp.Eval("JSON.stringify(LoriotBench.versions())");
            var outRoot = Path.Combine(runDir, "candidate"); Directory.CreateDirectory(outRoot);
            File.WriteAllText(Path.Combine(outRoot, "versions.json"), (string?)versions ?? "{}"); // M-9 : versions consignées
            foreach (var c in manifest)
            {
                var id = (string)c!["case"]!; var slideIdx = (int)c["slide"]! - 1; if (slideIdx >= keys.Count) continue;
                long total = (long)c["delayMs"]! + (long)c["durMs"]! * (int)c["repeat"]! * ((bool)c["autoReverse"]! ? 2 : 1) + 1000;
                var dir = Path.Combine(outRoot, id); Directory.CreateDirectory(dir);
                await cdp.Eval($"LoriotBench.loadCase({JsonSerializer.Serialize(keys[slideIdx])})");
                int f = 0;
                for (double t = 0; t <= total; t += 1000.0 / fps, f++)
                {
                    await cdp.Eval($"LoriotBench.seek({t.ToString(CultureInfo.InvariantCulture)})");
                    var shot = await cdp.Send("Page.captureScreenshot", new JsonObject { ["format"] = "png" });
                    File.WriteAllBytes(Path.Combine(dir, $"{f:00000}.png"), System.Convert.FromBase64String((string)shot!["data"]!));
                }
                Console.WriteLine($"{id} : {f} images");
            }
        }
        finally { try { proc.Kill(true); } catch { } }
        return 0;
    }
}

public static class Measure
{
    /// <summary>Lit le code d'identification (10 bits, coin inférieur gauche, §6.1) sur une image 1080p (ou proportionnelle).</summary>
    public static int? ReadCaseCode(Frame f)
    {
        double k = f.W / 1920.0; int code = 0;
        for (int b = 0; b < 10; b++)
        {
            int x = (int)((24 + 20 * b) * k), y = (int)(1048 * k); if (x >= f.W || y >= f.H) return null;
            var (r, g, bl) = f[x, y]; var l = 0.299 * r + 0.587 * g + 0.114 * bl;
            if (l < 100) code |= 1 << b; else if (l < 160) return null; // ni noir ni blanc : pas de code (transition, fond)
        }
        return code == 0 ? null : code;
    }

    public static int Run(string oracleDir, string candidateDir, string manifestPath, string referencePath, string outPath)
    {
        var manifest = JsonNode.Parse(File.ReadAllText(manifestPath))!.AsArray();
        var t = new Thresholds();
        // oracle : images successives de la vidéo entière ; segmentation par code de cas
        var oracleFrames = Directory.Exists(oracleDir) ? Directory.GetFiles(oracleDir, "*.png").OrderBy(x => x, StringComparer.Ordinal).ToList() : new List<string>();
        var byCase = new Dictionary<int, List<string>>();
        foreach (var p in oracleFrames) { var code = ReadCaseCode(PngDecoder.Decode(File.ReadAllBytes(p))); if (code is int c) (byCase.TryGetValue(c, out var l) ? l : byCase[c] = new List<string>()).Add(p); }
        var results = new List<CaseResult>(); var rows = new JsonArray();
        foreach (var m in manifest)
        {
            var id = (string)m!["case"]!; var fam = (string)m["family"]!; int num = int.Parse(id[^3..], CultureInfo.InvariantCulture);
            var cand = Directory.Exists(Path.Combine(candidateDir, id)) ? Directory.GetFiles(Path.Combine(candidateDir, id), "*.png").OrderBy(x => x, StringComparer.Ordinal).ToList() : new List<string>();
            CaseResult r;
            if (!byCase.TryGetValue(num, out var orc) || cand.Count == 0) r = Verdict.Ssim(id, fam, null, t);
            else
            {
                int n = Math.Min(orc.Count, cand.Count); var ssim = new List<double>(); var of = new List<Frame>(); var cf = new List<Frame>();
                for (int i = 0; i < n; i++) { var a = PngDecoder.Decode(File.ReadAllBytes(orc[i])); var b = PngDecoder.Decode(File.ReadAllBytes(cand[i])); of.Add(a); cf.Add(b); ssim.Add(Ssim.Bench(a, b)); }
                r = Verdict.Ssim(id, fam, ssim, t);
                var so = Timing.ChangeSpan(of); var sc = Timing.ChangeSpan(cf);
                bool timingOk = so == null && sc == null || so != null && sc != null && Timing.WithinOneFrame(so.Value.start, sc.Value.start) && Timing.WithinOneFrame(so.Value.end, sc.Value.end);
                var vals = new Dictionary<string, double>(r.Values) { ["startOracle"] = so?.start ?? -1, ["startCandidate"] = sc?.start ?? -1, ["endOracle"] = so?.end ?? -1, ["endCandidate"] = sc?.end ?? -1 };
                r = r with { Pass = r.Pass && timingOk, Values = vals, Note = timingOk ? null : "instants hors tolérance (± 1 image)" };
            }
            results.Add(r);
            rows.Add(new JsonObject { ["case"] = r.CaseId, ["family"] = r.Family, ["measured"] = r.Measured, ["pass"] = r.Pass, ["note"] = r.Note, ["values"] = new JsonObject(r.Values.OrderBy(k => k.Key, StringComparer.Ordinal).Select(kv => KeyValuePair.Create(kv.Key, (JsonNode?)JsonValue.Create(Math.Round(kv.Value, 5))))) });
        }
        Dictionary<string, double>? reference = File.Exists(referencePath) ? JsonNode.Parse(File.ReadAllText(referencePath))!["rates"]!.AsObject().ToDictionary(kv => kv.Key, kv => (double)kv.Value!) : null;
        var (rates, regressions) = Verdict.Rates(results, reference);
        var report = new JsonObject
        {
            ["format"] = "loriot.bench-report", ["product"] = "Eapsilon", ["benchVersion"] = Program.Version, ["thresholds"] = JsonSerializer.SerializeToNode(t),
            ["rates"] = new JsonObject(rates.OrderBy(k => k.Key, StringComparer.Ordinal).Select(kv => KeyValuePair.Create(kv.Key, (JsonNode?)JsonValue.Create(Math.Round(kv.Value, 4))))),
            ["regressions"] = new JsonArray(regressions.Select(x => (JsonNode?)JsonValue.Create(x)).ToArray()), ["cases"] = rows,
        };
        File.WriteAllText(outPath, report.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }).Replace("\r\n", "\n") + "\n");
        Console.WriteLine($"{results.Count(r => r.Pass)}/{results.Count} cas conformes ; régressions : {(regressions.Count == 0 ? "aucune" : string.Join(", ", regressions))}");
        return regressions.Count == 0 ? 0 : 3;
    }
}
