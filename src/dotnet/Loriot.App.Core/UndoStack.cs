using System.Text.Json.Nodes;

namespace Loriot.App;

/// <summary>Action annulable : instantanés avant/après d'une portion du document (déterministe, F-198).</summary>
public sealed record UndoEntry(string LabelKey, JsonObject Before, JsonObject After);

/// <summary>
/// Annuler / rétablir à plusieurs niveaux (F-198), historique conservé jusqu'à la fermeture du contenu, borné et annoncé.
/// Les actions portent sur l'objet JSON racine du projet (instantanés de `slides` et `course`).
/// </summary>
public sealed class UndoStack
{
    private readonly List<UndoEntry> _undo = new();
    private readonly List<UndoEntry> _redo = new();
    private readonly JsonObject _root;
    public int Capacity { get; }
    public bool Truncated { get; private set; }
    public event Action? Changed;

    public UndoStack(JsonObject root, int capacity = 500) { _root = root; Capacity = capacity; }

    public bool CanUndo => _undo.Count > 0;
    public bool CanRedo => _redo.Count > 0;
    public string? UndoLabel => _undo.Count > 0 ? _undo[^1].LabelKey : null;
    public string? RedoLabel => _redo.Count > 0 ? _redo[^1].LabelKey : null;

    private static readonly string[] Scope = { "course", "slides" };
    private JsonObject Snapshot() { var o = new JsonObject(); foreach (var k in Scope) o[k] = _root[k]?.DeepClone(); return o; }
    /// <summary>Variables et conditions, habillage : ces fenêtres ont leur propre « Annuler », celui-ci n'y touche pas.</summary>
    private static readonly string[] Apart = { "logic", "scenario", "look", "words", "docs", "glossary", "speakers" };
    private static void Keep(JsonObject? from, JsonObject? to, IEnumerable<string> keys) { if (to == null) return; foreach (var k in keys) { var v = from?[k]?.DeepClone(); to.Remove(k); if (v != null) to[k] = v; } }
    private void Restore(JsonObject s)
    {
        var now = Snapshot(); foreach (var k in Scope) _root[k] = s[k]?.DeepClone(); Keep(now["course"] as JsonObject, _root["course"] as JsonObject, Apart);
        foreach (var (k, v) in (_root["slides"] as JsonObject)?.ToList() ?? new()) Keep(now["slides"]?[k] as JsonObject, v as JsonObject, new[] { "look", "web", "speaker" });
    }

    /// <summary>Exécute une modification et l'enregistre ; une modification sans effet n'est pas enregistrée.</summary>
    public bool Do(string labelKey, Action<JsonObject> change)
    {
        var before = Snapshot();
        change(_root);
        var after = Snapshot();
        if (JsonNode.DeepEquals(before, after)) return false;
        _undo.Add(new UndoEntry(labelKey, before, after));
        _redo.Clear();
        if (_undo.Count > Capacity) { _undo.RemoveAt(0); Truncated = true; }
        Changed?.Invoke();
        return true;
    }

    public bool Undo()
    {
        if (_undo.Count == 0) return false;
        var e = _undo[^1]; _undo.RemoveAt(_undo.Count - 1);
        Restore(e.Before); _redo.Add(e); Changed?.Invoke(); return true;
    }

    public bool Redo()
    {
        if (_redo.Count == 0) return false;
        var e = _redo[^1]; _redo.RemoveAt(_redo.Count - 1);
        Restore(e.After); _undo.Add(e); Changed?.Invoke(); return true;
    }
}
