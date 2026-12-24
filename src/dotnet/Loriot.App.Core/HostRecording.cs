using System.Text.Json.Nodes;
using Loriot.Ooxml;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Ce que PowerPoint a enregistré avec « Enregistrer le diaporama » : voix, durée, avances (F-041). Lecture seule.</summary>
public static class HostRecording
{
    public static JsonObject? Of(JsonObject slide)
    {
        var n = NarrationContent.HostNarration(slide); var clicks = slide["timing"]?["recorded"] as JsonArray; if (n == null && clicks == null) return null;
        var o = new JsonObject(); if (n != null) { o["node"] = (string?)n["id"]; o["from"] = (long?)n["trim"]?["startMs"] ?? 0; o["cut"] = (long?)n["trim"]?["endMs"] ?? 0; }
        if ((long?)slide["transition"]?["advance"]?["afterMs"] is { } adv and > 0) o["adv"] = adv; if (clicks != null) o["clicks"] = clicks.DeepClone(); return o;
    }
    public static AssetBytes? Audio(ConversionOutput? conv, string key)
    {
        var s = ((conv?.Model["slides"] as JsonArray) ?? new()).OfType<JsonObject>().FirstOrDefault(x => (string?)x["key"] == key); return s != null && (string?)NarrationContent.HostNarration(s)?["media"] is { } id && conv!.Assets.TryGetValue(id, out var a) ? a : null;
    }
}
