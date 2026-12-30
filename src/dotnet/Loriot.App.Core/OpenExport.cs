// Export d'un quiz ou d'une activité vers le format ouvert de contenus interactifs H5P (F-213).
// Seuls les identifiants techniques imposés par le format sont repris. Le paquet ne contient que le contenu :
// les types de contenu sont ceux que la plateforme possède déjà.
using System.IO.Compression;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Loriot.App.Core;

public sealed record OpenExportReport(int Done, IReadOnlyList<(string Title, string Reason)> Left, IReadOnlyList<string> Notes);

public sealed class OpenExport(string contentDir, string lang, bool older = false)
{
    private readonly List<(string, string)> _left = new(); private readonly HashSet<string> _notes = new(); private readonly Dictionary<string, string> _files = new(StringComparer.OrdinalIgnoreCase); private readonly HashSet<string> _libs = new(); private int _n;
    private bool Fr => lang != "en";
    private string T(string fr, string en) => Fr ? fr : en;

    /// <summary>Versions des types de contenu ; « older » : plateformes qui n'ont pas encore la version la plus récente du questionnaire.</summary>
    private string Version(string lib) => lib switch { "H5P.QuestionSet" => older ? "1.20" : "1.21", "H5P.MultiChoice" => "1.16", "H5P.TrueFalse" => "1.8", "H5P.Blanks" => "1.14", "H5P.DragText" => "1.10", "H5P.Dialogcards" => "1.9", "H5P.Accordion" => "1.0", "H5P.AdvancedText" => "1.1", "H5P.Image" => "1.1", "H5P.Audio" => "1.5", "H5P.Video" => "1.6", _ => throw new ArgumentException(lib) };
    private string Lib(string lib) { _libs.Add(lib); return lib + " " + Version(lib); }

    /// <summary>Écrit le paquet ; rien n'est écrit si aucun élément n'a d'équivalent.</summary>
    public OpenExportReport Write(JsonObject content, string path)
    {
        var title = S(content, "title") is { Length: > 0 } t ? t : T("Contenu", "Content"); var quiz = S(content, "format").EndsWith(".quiz", StringComparison.Ordinal); var (main, body) = quiz ? Quiz(content, title) : Activity(content, title);
        if (body == null) return new(0, _left, _notes.ToList());
        _libs.Add(main!); var meta = new JsonObject
        {
            ["title"] = title, ["language"] = Fr ? "fr" : "en", ["mainLibrary"] = main, ["embedTypes"] = new JsonArray("iframe"), ["license"] = "U", ["defaultLanguage"] = Fr ? "fr" : "en",
            ["preloadedDependencies"] = new JsonArray(_libs.Order(StringComparer.Ordinal).Select(l => { var v = Version(l).Split('.'); return (JsonNode)new JsonObject { ["machineName"] = l, ["majorVersion"] = int.Parse(v[0]), ["minorVersion"] = int.Parse(v[1]) }; }).ToArray()),
        };
        var tmp = path + ".tmp";
        try
        {
            using (var z = ZipFile.Open(tmp, ZipArchiveMode.Create))
            {
                var o = new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
                void Text(string n, JsonNode j) { using var w = new StreamWriter(z.CreateEntry(n, CompressionLevel.Optimal).Open(), new System.Text.UTF8Encoding(false)); w.Write(j.ToJsonString(o)); }
                Text("h5p.json", meta); Text("content/content.json", body); foreach (var (src, dst) in _files) z.CreateEntryFromFile(src, "content/" + dst, CompressionLevel.NoCompression);
            }
            Loriot.Project.SafeFile.Move(tmp, path);
        }
        catch { try { File.Delete(tmp); } catch (IOException) { } throw; }
        return new(_n, _left, _notes.ToList());
    }

    // ---------- Quiz ----------
    private (string?, JsonObject?) Quiz(JsonObject f, string title)
    {
        var set = f["settings"] as JsonObject ?? new(); var list = new JsonArray(); var one = 0;
        foreach (var g in Arr(f, "groups"))
        {
            if (S(g, "mode") == "excluded") continue; if (S(g, "mode") == "draw") _notes.Add(T("Les tirages au sort par groupe ne sont pas repris : toutes les questions sont posées.", "Random draws by group are not kept: every question is asked."));
            foreach (var q in Arr(g, "questions")) { var name = Plain(S(q, "prompt")); if (name.Length == 0) name = Plain(S(q, "title")); if (Question(q, set) is { } p) { one++; list.Add(p); } else if (_left.Count == 0 || _left[^1].Item1 != name) _left.Add((name, T("pas de type équivalent", "no equivalent type"))); }
        }
        _n = one; if (one == 0) return (null, null);
        var pass = set["passing"] as JsonObject; var pct = S(pass, "kind") == "points" ? 50 : D(pass, "value") ?? 80; if (S(pass, "kind") == "points") _notes.Add(T("Le seuil en points est remplacé par 50 %.", "The pass mark in points is replaced by 50%."));
        _notes.Add(T("Le format calcule lui-même les points de chaque question : le barème n'est pas repris.", "The format works out the points of each question itself: your scoring is not kept.")); if (D(set, "timeLimit") is > 0) _notes.Add(T("Le temps limité n'est pas repris.", "The time limit is not kept."));
        var intro = f["intro"] as JsonObject; string M(string k) => Html(S(set[k] as JsonObject, "message")) is { Length: > 0 } m ? m : k == "pass" ? T("Réussi", "Passed") : T("À revoir", "To review");
        return ("H5P.QuestionSet", new JsonObject
        {
            ["introPage"] = new JsonObject { ["showIntroPage"] = B(intro, "show"), ["title"] = Plain(S(intro, "title") is { Length: > 0 } a ? a : title), ["introduction"] = Html(S(intro, "text")), ["startButtonText"] = T("Commencer", "Start") },
            ["progressType"] = "textual", ["passPercentage"] = (int)Math.Clamp(Math.Round(pct), 0, 100), ["questions"] = list, ["disableBackwardsNavigation"] = false, ["randomQuestions"] = B(set, "shuffleQuestions"),
            ["texts"] = new JsonObject
            {
                ["prevButton"] = T("Question précédente", "Previous question"), ["previous"] = T("Précédente", "Previous"), ["nextButton"] = T("Question suivante", "Next question"), ["next"] = T("Suivante", "Next"), ["finishButton"] = T("Terminer", "Finish"), ["submitButton"] = T("Envoyer", "Submit"),
                ["textualProgress"] = T("Question @current sur @total", "Question @current of @total"), ["jumpToQuestion"] = T("Question %d sur %total", "Question %d of %total"), ["questionLabel"] = "Question", ["readSpeakerProgress"] = T("Question @current sur @total", "Question @current of @total"), ["unansweredText"] = T("Sans réponse", "Unanswered"), ["answeredText"] = T("Répondue", "Answered"), ["currentQuestionText"] = T("Question en cours", "Current question"), ["navigationLabel"] = "Questions", ["questionSetInstruction"] = T("Choisissez la question à afficher", "Choose the question to show"), ["noQuestionAdded"] = T("Aucune question", "No question"),
            },
            ["endGame"] = new JsonObject
            {
                ["showResultPage"] = true, ["showSolutionButton"] = set["showCorrect"] == null || B(set, "showCorrect"), ["showRetryButton"] = D(set, "retakes") is not 0, ["noResultMessage"] = T("Terminé", "Finished"), ["message"] = T("Résultat", "Result"), ["amountCorrect"] = T("@finals réponses justes sur @totals", "@finals of @totals correct"), ["scoreBarLabel"] = T("@finals points sur @totals", "@finals points out of @totals"), ["scoreHeader"] = T("Points", "Points"),
                ["overallFeedback"] = Bands(pct, Plain(M("fail")), Plain(M("pass"))), ["solutionButtonText"] = T("Voir les réponses", "Show answers"), ["retryButtonText"] = T("Recommencer", "Try again"), ["finishButtonText"] = T("Terminer", "Finish"), ["submitButtonText"] = T("Envoyer", "Submit"), ["showAnimations"] = false, ["skippable"] = false, ["skipButtonText"] = T("Passer", "Skip"),
            },
            ["override"] = new JsonObject { ["checkButton"] = S(set, "submit") != "end" },
        });
    }
    private static JsonArray Bands(double pct, string low, string high) { var p = (int)Math.Clamp(Math.Round(pct), 1, 100); return new JsonArray(new JsonObject { ["from"] = 0, ["to"] = p - 1, ["feedback"] = low }, new JsonObject { ["from"] = p, ["to"] = 100, ["feedback"] = high }); }

    private JsonObject? Question(JsonObject q, JsonObject set)
    {
        var type = S(q, "type"); var prompt = Html(S(q, "prompt")); var name = Plain(S(q, "prompt")); if (B(q, "survey")) { _left.Add((name, T("question d'enquête, sans bonne réponse", "survey question, no right answer"))); return null; }
        if (S(q, "prompt").Contains("{{", StringComparison.Ordinal)) _notes.Add(T("Les champs remplis par l'apprenant ({{…}}) restent tels quels dans les énoncés.", "Learner fields ({{…}}) stay as they are in the questions.")); var fb = q["feedback"] as JsonObject; var tries = D(q, "attempts") ?? D(set, "attempts") ?? 1; var retry = tries != 1;
        switch (type)
        {
            case "truefalse":
                {
                    var c = Arr(q, "choices").ToList(); if (c.Count != 2) return null;
                    return Wrap("H5P.TrueFalse", name, new JsonObject
                    {
                        ["question"] = prompt, ["correct"] = B(c[0], "correct") ? "true" : "false", ["media"] = Media(q),
                        ["behaviour"] = Behave(retry, ("feedbackOnCorrect", Plain(S(fb, "correct"))), ("feedbackOnWrong", Plain(S(fb, "incorrect")))),
                        ["l10n"] = Labels(("trueText", Plain(S(c[0], "text"))), ("falseText", Plain(S(c[1], "text"))), ("score", T("@score points sur @total", "@score points out of @total")), ("checkAnswer", Check), ("submitAnswer", Check), ("showSolutionButton", Show), ("tryAgain", Again), ("wrongAnswerMessage", Wrong), ("correctAnswerMessage", Right)),
                    });
                }
            case "single" or "multiple":
                {
                    var c = Arr(q, "choices").ToList(); if (!c.Any(x => B(x, "correct"))) return null;
                    var answers = new JsonArray(c.Select(x => (JsonNode)new JsonObject { ["text"] = Html(S(x, "text")), ["correct"] = B(x, "correct"), ["tipsAndFeedback"] = new JsonObject { ["tip"] = "", ["chosenFeedback"] = S(fb, "mode") == "choice" ? Html(S(x, "feedback")) : "", ["notChosenFeedback"] = "" } }).ToArray()); if (c.Any(x => x["media"] != null)) _notes.Add(T("Les images placées dans les réponses ne sont pas reprises.", "Pictures inside answers are not kept."));
                    return Wrap("H5P.MultiChoice", name, new JsonObject
                    {
                        ["question"] = prompt, ["answers"] = answers, ["media"] = Media(q), ["overallFeedback"] = Overall(fb),
                        ["behaviour"] = Behave(retry, ("type", type == "single" ? "single" : "multi"), ("singlePoint", type == "single"), ("randomAnswers", q["shuffle"] != null ? B(q, "shuffle") : B(set, "shuffleAnswers")), ("showSolutionsRequiresInput", true), ("passPercentage", 100), ("showScorePoints", true)),
                        ["UI"] = Labels(("checkAnswerButton", Check), ("submitAnswerButton", Check), ("showSolutionButton", Show), ("tryAgainButton", Again), ("tipsLabel", Tip), ("tipAvailable", Tip), ("feedbackAvailable", T("Commentaire disponible", "Feedback available")), ("readFeedback", T("Lire le commentaire", "Read the feedback")), ("wrongAnswer", Wrong), ("correctAnswer", Right), ("shouldCheck", T("Il fallait cocher", "Should have been ticked")), ("shouldNotCheck", T("Il ne fallait pas cocher", "Should not have been ticked")), ("noInput", T("Répondez avant de voir la solution", "Answer before viewing the solution"))),
                    });
                }
            case "short": { var a = (q["accept"] as JsonArray ?? new()).Select(x => ((string?)x ?? "").Trim()).ToList(); return Typed(q, set, name, prompt, a, retry); }
            case "numeric": { var a = Arr(q, "conditions").Where(c => S(c, "op") == "eq" && D(c, "a") != null).Select(c => D(c, "a")!.Value.ToString(System.Globalization.CultureInfo.InvariantCulture)).ToList(); if (a.Count == 0) { _left.Add((name, T("réponse attendue dans un intervalle", "answer expected within a range"))); return null; } return Typed(q, set, name, prompt, a.Concat(a.Where(x => x.Contains('.')).Select(x => x.Replace('.', ','))).ToList(), retry); }
            case "cloze":
                {
                    var bank = S(q, "clozeMode") == "bank"; var bad = false;
                    var text = Regex.Replace(S(q, "text"), @"\[\[(.*?)\]\]", m => { var parts = m.Groups[1].Value.Split('|').Select(x => x.Trim()).ToList(); if (S(q, "clozeMode") == "list" && parts.FirstOrDefault(x => x.StartsWith('*')) is { } good) parts = new() { good[1..] }; else if (S(q, "clozeMode") == "list") parts = parts.Take(1).ToList(); if (bank) return "\u0002" + Soft(Plain(parts[0])) + "\u0002"; var ok = parts.Select(Plain).Where(Usable).ToList(); if (ok.Count == 0) { bad = true; return ""; } return "\u0002" + string.Join('/', ok) + "\u0002"; });
                    if (bad) { _left.Add((name, Unusable)); return null; }
                    if (S(q, "clozeMode") == "list") _notes.Add(T("Les textes à trous avec listes deviennent des trous à remplir au clavier.", "Gap texts with drop-down lists become gaps to type in."));
                    if (bank) return Drag(q, name, prompt, Plain(text.Replace("*", "∗")).Replace('\u0002', '*'), retry);
                    return Gaps(q, name, prompt, Html(text.Replace("*", "∗")).Replace('\u0002', '*'), B(q, "caseSensitive"), retry);
                }
            case "matching": return Drag(q, name, prompt, string.Join('\n', Arr(q, "pairs").Select(p => $"{Free(Plain(S(p, "left")))} : *{Soft(Plain(S(p, "right")))}*")), retry);
            case "sequence": return Drag(q, name, prompt, string.Join('\n', Arr(q, "items").Select((p, i) => $"{i + 1}. *{Soft(Plain(S(p, "text")))}*")), retry);
            case "sort": { var to = Arr(q, "targets").ToDictionary(x => S(x, "id"), x => Plain(S(x, "text"))); var o = Arr(q, "objects").Where(x => to.ContainsKey(S(x, "target"))).ToList(); if (o.Count == 0) return null; return Drag(q, name, prompt, string.Join('\n', o.Select(x => $"{Free(Plain(S(x, "text")))} : *{Soft(to[S(x, "target")])}*")), retry); }
            default: _left.Add((name, type switch { "hotspot" => T("zone à désigner sur une image", "area to point at on a picture"), "likert" => T("échelle d'opinion", "opinion scale"), "essay" => T("réponse rédigée", "written answer"), "info" => T("page d'information", "information page"), _ => T("pas de type équivalent", "no equivalent type") })); return null;
        }
    }
    private string Unusable => T("la réponse contient un caractère réservé par le format ( / : * )", "the answer contains a character reserved by the format ( / : * )");
    /// <summary>« / », « : » et « * » séparent les réponses dans le format, sans échappement possible.</summary>
    private static bool Usable(string s) => s.Length > 0 && s.IndexOfAny(new[] { '/', ':', '*' }) < 0;
    private static string Soft(string s) => s.Replace('*', '∗').Replace(':', '∶').Replace("\\+", "+").Replace("\\-", "-").Replace('\n', ' ');
    private static string Free(string s) => s.Replace('*', '∗').Replace('\n', ' ');

    private JsonObject? Typed(JsonObject q, JsonObject set, string name, string prompt, List<string> accept, bool retry)
    {
        _ = set; var ok = accept.Where(Usable).Distinct().ToList(); if (ok.Count == 0) { _left.Add((name, Unusable)); return null; } return Gaps(q, name, prompt, $"<p>*{Esc(string.Join('/', ok))}*</p>", B(q, "caseSensitive"), retry);
    }
    private JsonObject Gaps(JsonObject q, string name, string prompt, string text, bool cases, bool retry) => Wrap("H5P.Blanks", name, new JsonObject
    {
        ["text"] = prompt, ["questions"] = new JsonArray(text), ["media"] = Media(q), ["overallFeedback"] = Overall(q["feedback"] as JsonObject), ["showSolutions"] = Show, ["tryAgain"] = Again, ["checkAnswer"] = Check, ["submitAnswer"] = Check, ["notFilledOut"] = T("Remplissez tous les trous pour voir la solution", "Fill in every gap to view the solution"), ["answerIsCorrect"] = T("« :ans » est juste", "':ans' is right"), ["answerIsWrong"] = T("« :ans » est faux", "':ans' is wrong"), ["answeredCorrectly"] = Right, ["answeredIncorrectly"] = Wrong, ["solutionLabel"] = T("Bonne réponse :", "Right answer:"), ["inputLabel"] = T("Trou @num sur @total", "Gap @num of @total"), ["inputHasTipLabel"] = Tip, ["tipLabel"] = Tip, ["scoreBarLabel"] = Bar,
        ["behaviour"] = Behave(retry, ("caseSensitive", cases), ("showSolutionsRequiresInput", true), ("separateLines", false), ("acceptSpellingErrors", false)), ["a11yCheck"] = Check, ["a11yShowSolution"] = Show, ["a11yRetry"] = Again, ["a11yCheckingModeHeader"] = T("Correction", "Checking mode"),
    });
    private JsonObject Drag(JsonObject q, string name, string prompt, string text, bool retry) => Wrap("H5P.DragText", name, DragBody(prompt, text, (q["decoys"] as JsonArray ?? new()).Select(x => Soft(Plain((string?)x ?? ""))).Where(x => x.Length > 0), Media(q), Overall(q["feedback"] as JsonObject), retry));
    private JsonObject DragBody(string prompt, string text, IEnumerable<string> decoys, JsonNode? media, JsonNode? overall, bool retry) => new()
    {
        ["taskDescription"] = prompt, ["textField"] = text, ["distractors"] = string.Join(' ', decoys.Select(x => $"*{x}*")), ["media"] = media, ["overallFeedback"] = overall ?? new JsonArray(), ["checkAnswer"] = Check, ["submitAnswer"] = Check, ["tryAgain"] = Again, ["showSolution"] = Show, ["dropZoneIndex"] = T("Place @index.", "Slot @index."), ["empty"] = T("La place @index est vide.", "Slot @index is empty."), ["contains"] = T("La place @index contient @draggable.", "Slot @index holds @draggable."), ["ariaDraggableIndex"] = T("Mot @index sur @count.", "Word @index of @count."), ["tipLabel"] = Tip, ["correctText"] = Right, ["incorrectText"] = Wrong, ["resetDropTitle"] = T("Vider la place", "Empty the slot"), ["resetDropDescription"] = T("Vider cette place ?", "Empty this slot?"), ["grabbed"] = T("Mot pris.", "Word picked up."), ["cancelledDragging"] = T("Déplacement annulé.", "Move cancelled."), ["correctAnswer"] = T("Bonne réponse :", "Right answer:"), ["feedbackHeader"] = T("Commentaire", "Feedback"), ["scoreBarLabel"] = Bar,
        ["behaviour"] = new JsonObject { ["enableRetry"] = retry, ["enableSolutionsButton"] = true, ["enableCheckButton"] = true, ["instantFeedback"] = false }, ["a11yCheck"] = Check, ["a11yShowSolution"] = Show, ["a11yRetry"] = Again,
    };

    // ---------- Activités ----------
    private (string?, JsonObject?) Activity(JsonObject f, string title)
    {
        var items = Arr(f, "items").ToList(); var model = S(f, "model"); var view = S(f["def"] as JsonObject, "view"); var intro = Html(S(f, "intro"));
        if (model is "game" or "simulation" || !S(f, "format").EndsWith(".activity", StringComparison.Ordinal) || items.Count == 0) { _left.Add((title, T("pas de type équivalent", "no equivalent type"))); return (null, null); }
        _n = items.Count;
        if (model == "sorting") return ("H5P.DragText", DragBody(intro.Length > 0 ? intro : Html(title), string.Join('\n', items.Select(i => $"{Free(Plain(S(i, "title")))} : *{Soft(Plain(S(i, "group")))}*")), Array.Empty<string>(), null, null, true));
        if (view is "cards" or "gallery")
        {
            var cards = new JsonArray(); foreach (var i in items) { var c = new JsonObject { ["text"] = Html(S(i, "title")), ["answer"] = Html(S(i, "text")), ["tips"] = new JsonObject() }; if (i["media"] is JsonObject m && S(m, "kind") == "image" && Pack(m) is { } img) { c["image"] = img; c["imageAltText"] = S(m, "alt"); } else if (i["media"] is JsonObject m2 && S(m2, "kind") == "audio" && Pack(m2) is { } snd) c["audio"] = new JsonArray(snd); else if (i["media"] != null) _notes.Add(NoVideo); cards.Add(c); }
            return ("H5P.Dialogcards", new JsonObject
            {
                ["title"] = Html(title), ["mode"] = "normal", ["description"] = intro, ["dialogs"] = cards, ["behaviour"] = new JsonObject { ["enableRetry"] = true, ["disableBackwardsNavigation"] = false, ["scaleTextNotCard"] = false, ["randomCards"] = false, ["maxProficiency"] = 5, ["quickProgression"] = false },
                ["answer"] = T("Retourner", "Turn"), ["next"] = T("Suivante", "Next"), ["prev"] = T("Précédente", "Previous"), ["retry"] = Again, ["correctAnswer"] = T("Je savais", "I knew it"), ["incorrectAnswer"] = T("Je ne savais pas", "I did not know"), ["round"] = T("Tour @round", "Round @round"), ["cardsLeft"] = T("Cartes restantes : @number", "Cards left: @number"), ["nextRound"] = T("Tour @round", "Round @round"), ["startOver"] = Again, ["showSummary"] = T("Suite", "Next"), ["summary"] = T("Bilan", "Summary"), ["summaryCardsRight"] = T("Cartes sues :", "Cards known:"), ["summaryCardsWrong"] = T("Cartes à revoir :", "Cards to review:"), ["summaryCardsNotShown"] = T("Cartes non vues :", "Cards not shown:"), ["summaryOverallScore"] = T("Total", "Overall"), ["summaryCardsCompleted"] = T("Cartes acquises :", "Cards learnt:"), ["summaryCompletedRounds"] = T("Tours faits :", "Rounds done:"), ["summaryAllDone"] = T("Les @cards cartes sont acquises.", "All @cards cards are learnt."), ["progressText"] = T("Carte @card sur @total", "Card @card of @total"), ["cardFrontLabel"] = T("Recto", "Front"), ["cardBackLabel"] = T("Verso", "Back"), ["tipButtonLabel"] = Tip, ["audioNotSupported"] = T("Son non pris en charge", "Sound not supported"),
                ["confirmStartingOver"] = new JsonObject { ["header"] = Again, ["body"] = T("Recommencer depuis le début ?", "Start again from the beginning?"), ["cancelLabel"] = T("Annuler", "Cancel"), ["confirmLabel"] = Again },
            });
        }
        if (view != "toggle") _notes.Add(T("La mise en forme (étapes, onglets, frise…) devient une suite de volets à déplier.", "The layout (steps, tabs, timeline…) becomes a set of expanding panels.")); if (items.Any(i => i["media"] != null) || f["image"] != null) _notes.Add(T("Les images, sons et vidéos des volets ne sont pas repris.", "Pictures, sounds and videos of the panels are not kept."));
        if (intro.Length > 0) _notes.Add(T("La phrase d'introduction n'est pas reprise.", "The introduction is not kept."));
        return ("H5P.Accordion", new JsonObject { ["hTag"] = "h2", ["panels"] = new JsonArray(items.Select(i => { var h = S(i, "when") is { Length: > 0 } w ? w + " · " + Plain(S(i, "title")) : Plain(S(i, "title")); return (JsonNode)new JsonObject { ["title"] = h, ["content"] = new JsonObject { ["library"] = Lib("H5P.AdvancedText"), ["params"] = new JsonObject { ["text"] = Html(S(i, "text")) }, ["subContentId"] = Guid.NewGuid().ToString(), ["metadata"] = Meta("Text", h) } }; }).ToArray()) });
    }

    // ---------- Outils ----------
    private string Check => T("Vérifier", "Check"); private string Show => T("Voir la solution", "Show solution"); private string Again => T("Recommencer", "Try again"); private string Right => T("Bonne réponse", "Right answer"); private string Wrong => T("Mauvaise réponse", "Wrong answer"); private string Tip => T("Indice", "Hint"); private string Bar => T(":num points sur :total", ":num points out of :total"); private string NoVideo => T("Les vidéos des cartes ne sont pas reprises.", "Videos of the cards are not kept.");
    private JsonObject Labels(params (string K, string V)[] l) { var o = new JsonObject(); foreach (var (k, v) in l) o[k] = v; o["scoreBarLabel"] = Bar; o["a11yCheck"] = Check; o["a11yShowSolution"] = Show; o["a11yRetry"] = Again; return o; }
    private static JsonObject Behave(bool retry, params (string K, object V)[] l) { var o = new JsonObject { ["enableRetry"] = retry, ["enableSolutionsButton"] = true, ["enableCheckButton"] = true, ["confirmCheckDialog"] = false, ["confirmRetryDialog"] = false, ["autoCheck"] = false }; foreach (var (k, v) in l) o[k] = v switch { bool b => b, int i => i, _ => (string)v }; return o; }
    private JsonArray Overall(JsonObject? fb) { var a = Plain(S(fb, "correct")); var b = Plain(S(fb, "incorrect")); return a.Length + b.Length == 0 ? new JsonArray(new JsonObject { ["from"] = 0, ["to"] = 100, ["feedback"] = "" }) : Bands(100, b, a); }
    private static JsonObject Meta(string type, string title) => new() { ["contentType"] = type, ["license"] = "U", ["title"] = title.Length > 200 ? title[..200] : title };
    private JsonObject Wrap(string lib, string name, JsonObject p) => new() { ["library"] = Lib(lib), ["params"] = p, ["subContentId"] = Guid.NewGuid().ToString(), ["metadata"] = Meta(lib[4..], name.Length > 0 ? name : "Question") };
    private JsonObject Media(JsonObject q)
    {
        if (q["media"] is not JsonObject m || Pack(m) is not { } file) return new() { ["disableImageZooming"] = false }; var kind = S(m, "kind"); var lib = kind switch { "image" => "H5P.Image", "audio" => "H5P.Audio", _ => "H5P.Video" };
        var p = kind switch { "image" => new JsonObject { ["file"] = file, ["alt"] = S(m, "alt"), ["contentName"] = "Image" }, "audio" => new JsonObject { ["files"] = new JsonArray(file), ["playerMode"] = "full", ["fitToWrapper"] = false, ["controls"] = true, ["autoplay"] = false, ["audioNotSupported"] = T("Son non pris en charge", "Sound not supported") }, _ => new JsonObject { ["sources"] = new JsonArray(file), ["visuals"] = new JsonObject { ["fit"] = true, ["controls"] = true }, ["playback"] = new JsonObject { ["autoplay"] = false, ["loop"] = false }, ["l10n"] = new JsonObject { ["name"] = T("Vidéo", "Video"), ["loading"] = T("Chargement…", "Loading…"), ["noPlayers"] = T("Vidéo non prise en charge", "Video not supported"), ["noSources"] = T("Vidéo absente", "Video missing"), ["aborted"] = T("Lecture interrompue", "Playback stopped"), ["networkFailure"] = T("Réseau indisponible", "Network failure"), ["cannotDecode"] = T("Vidéo illisible", "Unable to decode the video"), ["formatNotSupported"] = T("Format non pris en charge", "Format not supported"), ["mediaEncrypted"] = T("Vidéo protégée", "Encrypted video"), ["unknownError"] = T("Erreur inconnue", "Unknown error"), ["invalidYtId"] = T("Adresse incorrecte", "Invalid address"), ["unknownYtId"] = T("Vidéo introuvable", "Video not found"), ["restrictedYt"] = T("Vidéo non partageable", "Video cannot be embedded") }, ["a11y"] = new JsonArray() } };
        if (m["cues"] is JsonArray { Count: > 0 }) _notes.Add(T("Les sous-titres des sons et vidéos ne sont pas repris.", "Captions of sounds and videos are not kept."));
        return new() { ["type"] = new JsonObject { ["library"] = Lib(lib), ["params"] = p, ["subContentId"] = Guid.NewGuid().ToString(), ["metadata"] = Meta(lib[4..], S(m, "alt") is { Length: > 0 } a ? a : lib[4..]) }, ["disableImageZooming"] = false };
    }
    private JsonObject? Pack(JsonObject m)
    {
        var r = S(m, "ref"); if (r.Length == 0 || r.Contains("..", StringComparison.Ordinal) || Path.IsPathRooted(r)) return null; var src = Path.GetFullPath(Path.Combine(contentDir, r)); if (!src.StartsWith(Path.GetFullPath(contentDir), StringComparison.OrdinalIgnoreCase) || !File.Exists(src)) { _notes.Add(T("Fichier introuvable : ", "File not found: ") + r); return null; }
        var kind = S(m, "kind"); var ext = Path.GetExtension(src).ToLowerInvariant(); var mime = (kind, ext) switch { ("image", ".png") => "image/png", ("image", ".jpg" or ".jpeg") => "image/jpeg", ("image", ".gif") => "image/gif", ("image", ".svg") => "image/svg+xml", ("audio", ".mp3") => "audio/mpeg", ("audio", ".m4a") => "audio/mp4", ("audio", ".wav") => "audio/wav", ("audio", ".ogg") => "audio/ogg", ("video", ".mp4") => "video/mp4", ("video", ".webm") => "video/webm", _ => null };
        if (mime == null || ext == ".svg") { _notes.Add(T("Type de fichier refusé par le format : ", "File type refused by the format: ") + Path.GetFileName(src)); return null; }
        if (!_files.TryGetValue(src, out var dst)) _files[src] = dst = $"{kind}s/{kind}-{_files.Count + 1}{ext}"; var o = new JsonObject { ["path"] = dst, ["mime"] = mime, ["copyright"] = new JsonObject { ["license"] = "U" } }; if (kind == "image" && Size(src) is { } z) { o["width"] = z.W; o["height"] = z.H; } return o;
    }
    /// <summary>Dimensions d'une image PNG, GIF ou JPEG, lues dans son en-tête.</summary>
    internal static (int W, int H)? Size(string f)
    {
        using var s = File.OpenRead(f); var b = new byte[Math.Min(s.Length, 262144)]; s.ReadExactly(b); if (b.Length < 24) return null; if (b[0] == 0x89) return (b[18] << 8 | b[19] | b[16] << 24 | b[17] << 16, b[22] << 8 | b[23] | b[20] << 24 | b[21] << 16); if (b[0] == 'G') return (b[6] | b[7] << 8, b[8] | b[9] << 8);
        for (var i = 2; i + 9 < b.Length && b[i] == 0xFF; i += 2 + (b[i + 2] << 8 | b[i + 3])) if (b[i + 1] is >= 0xC0 and <= 0xCF and not (0xC4 or 0xC8 or 0xCC)) return (b[i + 7] << 8 | b[i + 8], b[i + 5] << 8 | b[i + 6]); return null;
    }
    private static string Esc(string s) => s.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;").Replace("\"", "&quot;");
    private static string S(JsonObject? o, string k) => o?[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";
    private static bool B(JsonObject? o, string k) => o?[k] is JsonValue v && v.TryGetValue<bool>(out var b) && b;
    private static double? D(JsonObject? o, string k) => o?[k] is JsonValue v && v.TryGetValue<double>(out var d) ? d : null;
    private static IEnumerable<JsonObject> Arr(JsonObject? o, string k) => (o?[k] as JsonArray)?.OfType<JsonObject>() ?? Enumerable.Empty<JsonObject>();
    /// <summary>Texte sans mise en forme.</summary>
    internal static string Plain(string s) => Regex.Replace(Regex.Replace(Regex.Replace(s, @"\[([^\]]+)\]\([^)\s]+\)", "$1"), @"\*\*(.+?)\*\*", "$1"), @"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", "$1").Trim();
    /// <summary>Texte enrichi léger → HTML : gras, italique, liens, listes, paragraphes. Une formule `$…$` prend les délimiteurs `\( … \)`.</summary>
    internal static string Html(string s)
    {
        if (s.Trim().Length == 0) return ""; string In(string x) { x = Esc(x); x = Regex.Replace(x, @"(?<!\\)\$(?=\S)(.+?)(?<=\S)\$(?!\d)", @"\($1\)"); x = Regex.Replace(x, @"\[([^\]]+)\]\((https?://[^)\s]+)\)", "<a href=\"$2\" target=\"_blank\">$1</a>"); x = Regex.Replace(x, @"\*\*(.+?)\*\*", "<strong>$1</strong>"); return Regex.Replace(x, @"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", "<em>$1</em>"); }
        var o = new System.Text.StringBuilder(); var ul = false; var p = false; void End() { if (p) o.Append("</p>"); if (ul) o.Append("</ul>"); p = ul = false; }
        foreach (var l in s.Replace("\r", "").Split('\n')) { if (l.StartsWith("- ", StringComparison.Ordinal)) { if (!ul) { End(); o.Append("<ul>"); ul = true; } o.Append("<li>").Append(In(l[2..])).Append("</li>"); } else if (l.Trim().Length == 0) End(); else { if (ul) End(); o.Append(p ? "<br>" : "<p>").Append(In(l)); p = true; } }
        End(); return o.ToString();
    }
}
