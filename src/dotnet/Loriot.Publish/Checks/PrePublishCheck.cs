using System.Text.Json.Nodes;
using Loriot.Project;
using Loriot.Publish.Module;
using Loriot.Publish.Scorm;

namespace Loriot.Publish.Checks;

public enum Severity { Error, Warning, Info }

/// <summary>Problème du contrôle pré-publication (F-208) : code stable, arguments, localisation (diapositive, objet).</summary>
public sealed record Issue(Severity Severity, string Code, string? Slide, string? Object, IReadOnlyDictionary<string, string> Args)
{
    public string Message(string lang) => CheckMessages.Format(lang, Code, Args);
}

/// <summary>Correcteur orthographique (Windows : ISpellChecker, §1.13). Renvoie les mots inconnus d'un texte.</summary>
public interface ISpellChecker
{
    /// <summary>null si aucun dictionnaire n'est installé pour la langue (« non vérifié »).</summary>
    IReadOnlyList<string>? Misspelled(string text, string lang);
}

public sealed class CheckContext
{
    public LmsTarget Lms { get; init; }
    /// <summary>Normes gérées par le LMS déclaré par l'auteur (vide = non déclaré).</summary>
    public IReadOnlyCollection<LmsTarget> DeclaredLmsSupports { get; init; } = Array.Empty<LmsTarget>();
    public string? PresentationDir { get; init; }
    public string? OutputDir { get; init; }
    /// <summary>Dossier de données du projet (quiz attachés).</summary>
    public string? ContentDir { get; init; }
    public ISpellChecker? Spell { get; init; }
    public Func<string, bool>? PersonalDictionary { get; init; }
}

/// <summary>
/// Contrôle pré-publication : chaque problème est listé une fois, classé par gravité, avec sa localisation.
/// Publication possible malgré les avertissements, jamais malgré une erreur bloquante.
/// </summary>
public static class PrePublishCheck
{
    public static List<Issue> Run(JsonObject model, ProjectDocument project, CheckContext ctx)
    {
        var issues = new List<Issue>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        void Add(Severity sev, string code, string? slide, string? obj, params (string, string)[] args)
        {
            var key = code + "|" + slide + "|" + obj + "|" + string.Join(",", args.Select(a => a.Item2));
            if (seen.Add(key)) issues.Add(new Issue(sev, code, slide, obj, args.ToDictionary(a => a.Item1, a => a.Item2)));
        }
        var slides = ((model["slides"] as JsonArray) ?? new JsonArray()).OfType<JsonObject>().ToList();
        var keys = slides.Select(s => (string)s["key"]!).ToHashSet(StringComparer.Ordinal);
        var lang = (string?)project.Course["lang"] ?? "fr";
        var nav = (string?)project.Course["navigation"] ?? "free";
        var narration = NarrationContent.Load(ctx.ContentDir);
        foreach (var m in ((narration?["music"] as JsonArray) ?? new()).OfType<JsonObject>()) if (QuizContent.MediaFile(ctx.ContentDir!, (string?)m["ref"] ?? "") == null) Add(Severity.Warning, "musicMissing", null, null, ("file", (string?)m["name"] ?? ""));

        foreach (var s in slides)
        {
            var key = (string)s["key"]!;
            var set = project.Slides[key] as JsonObject;
            if ((bool?)set?["aiDraft"] == true) Add(Severity.Warning, "aiDraft", key, null);
            // fidélité : effets et objets approchés, en repli ou non pris en charge
            foreach (var fx in Effects(s))
            {
                var st = (string?)fx["fidelity"]?["status"];
                var name = (string?)fx["source"]?["omDisplayName"] ?? (string?)fx["kind"] ?? "";
                if (st == "approx") Add(Severity.Warning, "effectApprox", key, (string?)fx["target"]?["node"], ("effect", name));
                else if (st == "fallback") Add(Severity.Warning, "effectFallback", key, (string?)fx["target"]?["node"], ("effect", name));
                else if (st == "unsupported") Add(Severity.Warning, "effectUnsupported", key, (string?)fx["target"]?["node"], ("effect", name));
            }
            foreach (var n in ModulePublisher.Nodes(s["layers"]))
            {
                var id = (string?)n["id"]; var nm = (string?)n["name"] ?? "";
                var st = (string?)n["fidelity"]?["status"];
                if (st == "unsupported") Add(Severity.Warning, "objectUnsupported", key, id, ("name", nm));
                var kind = (string?)n["kind"];
                var alt = Alt(project, key, id) ?? (string?)n["altText"];
                var deco = Decorative(project, key, id) ?? (bool?)n["decorative"] ?? false;
                if (kind is "picture" or "chart" or "static" or "media" && string.IsNullOrWhiteSpace(alt) && !deco)
                    Add(Severity.Warning, "missingAlt", key, id, ("name", nm));
                if (kind == "media" && n["media"] is JsonValue mv && mv.TryGetValue<string>(out var mediaId))
                {
                    var asset = (model["media"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(m => (string?)m["id"] == mediaId);
                    if (asset?["source"]?["online"] != null) Add(Severity.Warning, "onlineMedia", key, id, ("name", nm));
                    if (asset != null && (bool?)asset["browserPlayable"] == false) Add(Severity.Warning, "mediaNotPlayable", key, id, ("name", nm));
                }
            }
            // liens et actions
            foreach (var (action, objId) in Actions(s))
            {
                switch ((string?)action["kind"])
                {
                    case "slide":
                        var target = (string?)action["slide"];
                        if (target == null || !keys.Contains(target)) Add(Severity.Warning, "brokenSlideLink", key, objId, ("target", target ?? ""));
                        else if (nav == "limited") Add(Severity.Info, "linkLimitedNav", key, objId, ("target", target));
                        break;
                    case "file":
                        var p = (string?)action["path"] ?? "";
                        if (DocsContent.Find(project, ctx.ContentDir, p) == null && (ctx.PresentationDir == null || !File.Exists(Path.Combine(ctx.PresentationDir, p.Replace('\\', Path.DirectorySeparatorChar)))))
                            Add(Severity.Warning, "brokenFileLink", key, objId, ("path", p));
                        break;
                    case "url": Add(Severity.Info, "externalLink", key, objId, ("url", (string?)action["url"] ?? "")); break;
                    case "unsupported": Add(Severity.Warning, "actionNotKept", key, objId, ("what", (string?)action["what"] ?? "")); break;
                }
            }
            // navigation : impasses, destinations supprimées, boucles
            var adv = set?["advance"] as JsonObject;
            var mode = (string?)adv?["mode"] ?? "click";
            var hasLink = Actions(s).Any(a => (string?)a.Action["kind"] is "slide" or "next" or "last" or "first" or "lastViewed");
            var nextDisabled = (string?)set?["nav"]?["next"]?["kind"] == "disabled";
            if ((mode == "none" || nextDisabled) && !hasLink) Add(Severity.Warning, "deadEnd", key, null);
            if ((bool?)set?["locked"] == true && mode == "none" && !hasLink) Add(Severity.Warning, "lockedDeadEnd", key, null);
            foreach (var dir in new[] { "next", "prev" })
                if (set?["nav"]?[dir] is JsonObject t && (string?)t["kind"] == "slide" && !keys.Contains((string?)t["slide"] ?? ""))
                    Add(Severity.Warning, "navTargetDeleted", key, null, ("direction", dir), ("target", (string?)t["slide"] ?? ""));
            if (set?["nav"]?["next"] is JsonObject self && (string?)self["kind"] == "slide" && (string?)self["slide"] == key)
                Add(Severity.Warning, "navLoop", key, null);
            // narration : piste calculée et présente, sous-titres, rencontre avec un quiz
            if (NarrationContent.Slide(narration, key) is { } voice && (NarrationContent.HasClips(voice) || NarrationContent.Ms(voice) > 0))
            {
                if (set?["content"] is JsonObject) Add(Severity.Warning, "narrationOnQuiz", key, null);
                else if (NarrationContent.HasClips(voice))
                {
                    if (NarrationContent.TrackRef(voice) is not { } tr) Add(Severity.Error, "narrationNotReady", key, null);
                    else if (QuizContent.MediaFile(ctx.ContentDir!, tr) == null) Add(Severity.Error, "narrationMissing", key, null, ("file", tr));
                    if (voice["cues"] is not JsonArray { Count: > 0 }) Add(Severity.Info, "narrationNoCaptions", key, null);
                }
            }
            // enregistrement de PowerPoint : deux voix à la fois, durée plus courte que les animations (F-041)
            var told = NarrationContent.Slide(narration, key);
            if (NarrationContent.HostNarration(s) is { } hv && set?["content"] is not JsonObject && NarrationContent.HasClips(told) && !NarrationContent.Drops(told, (string?)hv["id"] ?? "")) Add(Severity.Warning, "hostNarrationTwice", key, null);
            foreach (var c in NarrationContent.CamRefs(told)) if (QuizContent.MediaFile(ctx.ContentDir!, c) == null) Add(Severity.Error, "cameraMissing", key, null, ("file", c));
            var after = (double?)(adv?["afterMs"]) ?? (adv?["mode"] == null ? (double?)s["transition"]?["advance"]?["afterMs"] : null); var need = CheckMessages.AutoMs(s);
            if (after is { } am && mode2(adv) && NarrationContent.Ms(told ?? new()) <= 0 && need > am + 50) Add(Severity.Info, "advanceShort", key, null, ("a", Sec(am)), ("b", Sec(need)));
            static bool mode2(JsonObject? a) => (string?)a?["mode"] is null or "auto" or "both";
            static string Sec(double v) => (Math.Ceiling(v / 100) / 10).ToString("0.0", System.Globalization.CultureInfo.GetCultureInfo("fr-FR"));
            // quiz attaché : fichier, contenu, destinations
            if (set?["content"] is JsonObject content)
            {
                var quiz = QuizContent.Attached(ctx.ContentDir, content); var ck = ContentKind.Of(content).Prop;
                if (quiz == null) Add(Severity.Error, ck + "Missing", key, null);
                else
                {
                    var qt = (string?)quiz["title"] ?? "";
                    foreach (var e in (quiz["check"]?["errors"] as JsonArray ?? new JsonArray()).Select(x => (string?)x).OfType<string>()) Add(Severity.Error, ck + "Error", key, null, ("title", qt), ("detail", e));
                    foreach (var e in (quiz["check"]?["warnings"] as JsonArray ?? new JsonArray()).Select(x => (string?)x).OfType<string>()) Add(Severity.Info, ck + "Warning", key, null, ("title", qt), ("detail", e));
                    foreach (var r in QuizContent.MediaRefs(quiz).Distinct(StringComparer.Ordinal)) if (QuizContent.MediaFile(ctx.ContentDir!, r) == null) Add(Severity.Warning, ck + "MediaMissing", key, null, ("title", qt), ("file", r));
                }
                if (PlayerConfigBuilder.SlideHidden(s, set)) Add(Severity.Warning, ck + "Hidden", key, null);
                foreach (var k in new[] { "onPass", "onFail" })
                    if (content[k] is JsonObject d && (string?)d["kind"] == "slide" && !keys.Contains((string?)d["slide"] ?? "")) Add(Severity.Warning, "quizTargetDeleted", key, null);
            }
            // orthographe (langue de chaque passage)
            if (ctx.Spell != null)
                foreach (var (text, l) in Texts(s, lang))
                {
                    var bad = ctx.Spell.Misspelled(text, l);
                    if (bad == null) { Add(Severity.Info, "spellNoDictionary", key, null, ("lang", l)); continue; }
                    foreach (var w in bad.Distinct(StringComparer.Ordinal))
                        if (ctx.PersonalDictionary?.Invoke(w) != true) Add(Severity.Info, "spelling", key, null, ("word", w), ("lang", l));
                }
        }
        if ((int?)project.Course["look"]?["low"] is > 0) Add(Severity.Warning, "lookContrast", null, null);
        AttachCheck.Run(project, slides, ctx.ContentDir, (sev, code, slide, args) => Add(sev, code, slide, null, args));
        LogicCheck.Run(project, slides, keys, (code, slide, n) => Add(Severity.Warning, code, slide, null, ("n", n.ToString(System.Globalization.CultureInfo.InvariantCulture))));
        ScenarioCheck.Run(project, slides, (code, slide) => Add(Severity.Warning, code, slide, null));
        // polices non incorporables
        foreach (var f in ((model["fonts"] as JsonArray) ?? new JsonArray()).OfType<JsonObject>())
            if ((bool?)f["embeddable"] == false) Add(Severity.Info, "fontSubstitution", null, null, ("font", (string?)f["name"] ?? ""));
        // norme LMS
        if (ctx.Lms != LmsTarget.None && ctx.DeclaredLmsSupports.Count > 0 && !ctx.DeclaredLmsSupports.Contains(ctx.Lms))
            Add(Severity.Warning, "lmsStandardUnsupported", null, null, ("standard", ctx.Lms.ToString()));
        if (ctx.Lms == LmsTarget.Scorm12) Add(Severity.Info, "scorm12SingleStatus", null, null);
        // diapositives toutes masquées / première masquée
        var visible = slides.Where(s => !PlayerConfigBuilder.SlideHidden(s, project.Slides[(string)s["key"]!] as JsonObject)).ToList();
        if (visible.Count == 0) Add(Severity.Error, "noVisibleSlide", null, null);
        // chemin de sortie trop long (bloquant)
        if (ctx.OutputDir != null && Path.GetFullPath(ctx.OutputDir).Length > ModulePublisher.MaxWindowsPath - 60)
            Add(Severity.Error, "pathTooLong", null, null, ("path", ctx.OutputDir));
        return issues.OrderBy(i => i.Severity).ThenBy(i => Index(slides, i.Slide)).ToList();
    }

    public static bool CanPublish(IEnumerable<Issue> issues) => issues.All(i => i.Severity != Severity.Error);

    private static int Index(List<JsonObject> slides, string? key) => key == null ? -1 : slides.FindIndex(s => (string?)s["key"] == key);

    private static string? Alt(ProjectDocument p, string slide, string? id) => id == null ? null : (string?)p.Slides[slide]?["a11y"]?["altText"]?[id];
    private static bool? Decorative(ProjectDocument p, string slide, string? id) => id == null ? null : (bool?)p.Slides[slide]?["a11y"]?["decorative"]?[id];

    private static IEnumerable<JsonObject> Effects(JsonObject s)
    {
        foreach (var st in (s["timing"]?["main"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
            foreach (var e in (st["effects"] as JsonArray ?? new JsonArray()).OfType<JsonObject>()) yield return e;
        foreach (var q in (s["timing"]?["interactive"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
            foreach (var e in (q["effects"] as JsonArray ?? new JsonArray()).OfType<JsonObject>()) yield return e;
    }

    private static IEnumerable<(JsonObject Action, string? Object)> Actions(JsonObject s)
    {
        foreach (var n in ModulePublisher.Nodes(s["layers"]))
        {
            var id = (string?)n["id"];
            if (n["action"]?["click"] is JsonObject c) yield return (c, id);
            if (n["action"]?["hover"] is JsonObject h) yield return (h, id);
            foreach (var r in RunLinks(n["text"])) yield return (r, id);
        }
    }

    private static IEnumerable<JsonObject> RunLinks(JsonNode? text)
    {
        foreach (var p in (text?["paragraphs"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
            foreach (var r in (p["runs"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
                if (r["link"] is JsonObject l) yield return l;
    }

    private static IEnumerable<(string Text, string Lang)> Texts(JsonObject s, string courseLang)
    {
        var slideLang = (string?)s["lang"] ?? courseLang;
        foreach (var n in ModulePublisher.Nodes(s["layers"]))
            foreach (var p in (n["text"]?["paragraphs"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
                foreach (var r in (p["runs"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
                    if ((string?)r["text"] is { Length: > 0 } t) yield return (t, (string?)r["lang"] ?? (string?)p["lang"] ?? (string?)n["lang"] ?? slideLang);
    }
}

/// <summary>Textes des problèmes (français et anglais), hors du code d'analyse.</summary>
public static class CheckMessages
{
    private static readonly Dictionary<string, (string Fr, string En)> T = new(StringComparer.Ordinal)
    {
        ["effectApprox"] = ("Effet « {effect} » approché.", "Effect “{effect}” approximated."),
        ["effectFallback"] = ("Effet « {effect} » en repli (rendu par PowerPoint).", "Effect “{effect}” falls back to a PowerPoint rendering."),
        ["effectUnsupported"] = ("Effet « {effect} » non pris en charge.", "Effect “{effect}” not supported."),
        ["objectUnsupported"] = ("Objet « {name} » non pris en charge.", "Object “{name}” not supported."),
        ["aiDraft"] = ("Brouillon écrit par l'IA, pas encore marqué comme relu (fenêtre « Assistant »).", "Draft written by AI, not marked as reviewed yet (“Assistant” window)."),
        ["lookContrast"] = ("Habillage du lecteur : une couleur est trop proche du fond pour être lue par tous (« Habillage »).", "Player skin: a colour is too close to the background to be read by everyone (“Player skin”)."),
        ["logicObject"] = ("Règle {n} : elle vise un objet qui n'est plus sur la diapositive (« Variables et conditions »).", "Rule {n} points to an object that is no longer on the slide (“Variables and conditions”)."),
        ["logicSlide"] = ("Règle {n} : elle mène à une diapositive supprimée (« Variables et conditions »).", "Rule {n} leads to a deleted slide (“Variables and conditions”)."),
        ["logicVar"] = ("Règle {n} : il lui manque une variable, un objet ou une action (« Variables et conditions »).", "Rule {n} lacks a variable, an object or an action (“Variables and conditions”)."),
        ["pathStart"] = ("Parcours : le départ ne mène à aucune diapositive.", "Path: the start leads to no slide."),
        ["pathEnd"] = ("Parcours : aucune « Fin » n'est atteinte, le cours ne sera pas marqué comme terminé.", "Path: no “End” is reached, the course will not be marked as completed."),
        ["pathGone"] = ("Parcours : une diapositive du schéma a été supprimée, elle sera traversée.", "Path: a slide of the diagram was deleted, it will be passed through."),
        ["pathLost"] = ("Parcours : aucun chemin ne mène à cette diapositive.", "Path: no way leads to this slide."),
        ["pathOpen"] = ("Parcours : une sortie ne mène nulle part.", "Path: an exit leads nowhere."),
        ["docMissing"] = ("Document joint introuvable : « {title} » (« Documents »).", "Attached document not found: “{title}” (“Documents”)."),
        ["docAddress"] = ("Lien joint « {title} » : son adresse n'est pas valable (« Documents »).", "Attached link “{title}”: its address is not valid (“Documents”)."),
        ["docGone"] = ("Lien joint « {title} » : la page n'existe plus à cette adresse.", "Attached link “{title}”: the page no longer exists at this address."),
        ["docsNoSkin"] = ("Des documents sont joints, mais le module est publié sans commandes : rien ne permettra de les ouvrir.", "Documents are attached but the module is published without controls: nothing will open them."),
        ["speakerName"] = ("Une fiche d'intervenant n'a pas de nom : elle ne sera pas montrée (« Intervenants »).", "A presenter card has no name: it will not be shown (“Presenters”)."),
        ["speakerImage"] = ("Intervenant « {name} » : une image est introuvable, ses initiales la remplaceront.", "Presenter “{name}”: an image is missing, initials will replace it."),
        ["speakerContact"] = ("Intervenant « {name} » : l'adresse du site ou du courriel n'est pas valable, elle ne sera pas montrée.", "Presenter “{name}”: the website or e-mail address is not valid and will not be shown."),
        ["speakerGone"] = ("L'intervenant choisi pour cette diapositive a été supprimé : elle n'en montrera aucun, ou celui du cours.", "The presenter chosen for this slide was deleted: it will show none, or the course's."),
        ["webTitle"] = ("Contenu web sans titre : les lecteurs d'écran ne pourront pas l'annoncer.", "Web content without a title: screen readers cannot announce it."),
        ["webAddress"] = ("Contenu web « {title} » : son adresse n'est pas valable.", "Web content “{title}”: its address is not valid."),
        ["webRefused"] = ("« {title} » refuse de s'afficher dans une autre page : choisissez « Dans une nouvelle fenêtre ».", "“{title}” refuses to be shown inside another page: choose “In a new window”."),
        ["webGone"] = ("« {title} » : la page n'existe plus à cette adresse.", "“{title}”: the page no longer exists at this address."),
        ["webHttp"] = ("« {title} » a une adresse http, non sécurisée : elle ne s'affichera pas sur une plateforme en https.", "“{title}” has a non-secure http address: it will not show on an https platform."),
        ["webOnline"] = ("« {title} » demandera une connexion à internet.", "“{title}” will need an internet connection."),
        ["webEmpty"] = ("Contenu web « {title} » : le code d'intégration est vide.", "Web content “{title}”: the embed code is empty."),
        ["webMissing"] = ("Contenu web « {title} » : ses fichiers sont introuvables dans le projet.", "Web content “{title}”: its files cannot be found in the project."),
        ["webHeavy"] = ("Contenu web « {title} » : {size} Mo, le module sera long à charger.", "Web content “{title}”: {size} MB, the module will be slow to load."),
        ["webOnQuiz"] = ("Cette diapositive porte un quiz ou une activité : son contenu web ne sera pas montré.", "This slide holds a quiz or an activity: its web content will not show."),
        ["webClear"] = ("Le mot de passe ne protège pas les fichiers HTML ni les codes d'intégration : ils restent lisibles dans le module.", "The password does not protect HTML files or embed codes: they stay readable in the module."),
        ["missingAlt"] = ("« {name} » n'a pas de texte alternatif. Ajoutez-le avec la commande « Descriptions ».", "“{name}” has no alternative text. Add it with the “Descriptions” command."),
        ["onlineMedia"] = ("Média en ligne « {name} » : il demandera une connexion.", "Online media “{name}” will need a connection."),
        ["mediaNotPlayable"] = ("Média « {name} » non lisible par les navigateurs.", "Media “{name}” cannot be played by browsers."),
        ["brokenSlideLink"] = ("Lien vers une diapositive absente ({target}).", "Link to a missing slide ({target})."),
        ["linkLimitedNav"] = ("Navigation limitée : le lien vers {target} reste inactif tant que la diapositive n'a pas été vue.", "Limited navigation: the link to {target} stays inactive until that slide has been viewed."),
        ["brokenFileLink"] = ("Fichier lié introuvable : {path}.", "Linked file not found: {path}."),
        ["externalLink"] = ("Lien externe : {url}.", "External link: {url}."),
        ["actionNotKept"] = ("Action « {what} » non reprise dans le module.", "Action “{what}” is not kept in the module."),
        ["narrationOnQuiz"] = ("Cette diapositive porte un quiz : sa narration ne sera pas jouée.", "This slide holds a quiz: its narration will not play."),
        ["narrationNotReady"] = ("La narration n'a pas été enregistrée jusqu'au bout : ouvrez l'éditeur de narration et enregistrez.", "The narration was not fully saved: open the narration editor and save."),
        ["hostNarrationTwice"] = ("Deux voix joueraient ensemble : celle de PowerPoint et celle d'Omegia. Ouvrez la narration, « Reprendre de PowerPoint… », et choisissez.", "Two voices would play together: PowerPoint's and Omegia's. Open the narration, “Take from PowerPoint…”, and choose."),
        ["cameraMissing"] = ("La vidéo de l'intervenant est introuvable : {file}.", "The presenter video cannot be found: {file}."),
        ["advanceShort"] = ("L'avance automatique est réglée à {a} s, mais les animations durent {b} s : la diapositive attendra leur fin. Réglez la durée à {b} s pour lever l'ambiguïté.", "Automatic advance is set to {a} s but the animations last {b} s: the slide will wait for them. Set the duration to {b} s to make this explicit."),
        ["narrationMissing"] = ("Le fichier de narration est introuvable : {file}.", "The narration file cannot be found: {file}."),
        ["narrationNoCaptions"] = ("Narration sans sous-titres : les personnes sourdes ou sans son n'auront pas le contenu parlé.", "Narration without captions: deaf learners or learners without sound will miss the spoken content."),
        ["musicMissing"] = ("Fond sonore introuvable : {file}.", "Background music not found: {file}."),
        ["deadEnd"] = ("Impasse : aucune façon d'avancer depuis cette diapositive.", "Dead end: no way to move on from this slide."),
        ["lockedDeadEnd"] = ("Diapositive verrouillée sans avance possible.", "Locked slide with no way to advance."),
        ["navTargetDeleted"] = ("La destination « {direction} » ({target}) a été supprimée.", "The “{direction}” destination ({target}) was deleted."),
        ["navLoop"] = ("Boucle : la commande d'avance ramène à cette diapositive.", "Loop: the next command leads back to this slide."),
        ["spelling"] = ("Mot inconnu du dictionnaire ({lang}) : « {word} ».", "Word not in the dictionary ({lang}): “{word}”."),
        ["spellNoDictionary"] = ("Orthographe non vérifiée : dictionnaire {lang} absent.", "Spelling not checked: no {lang} dictionary."),
        ["fontSubstitution"] = ("Police de substitution pour « {font} » (non incorporable).", "Substitute font for “{font}” (not embeddable)."),
        ["lmsStandardUnsupported"] = ("La plateforme déclarée ne gère pas la norme choisie ({standard}).", "The declared platform does not support the chosen standard ({standard})."),
        ["scorm12SingleStatus"] = ("SCORM 1.2 ne transmet qu'un statut unique (achèvement et réussite combinés).", "SCORM 1.2 sends a single status (completion and success combined)."),
        ["activityMissing"] = ("L'activité de cette diapositive est introuvable : rattachez-la ou retirez-la.", "The activity on this slide cannot be found: attach it again or remove it."),
        ["activityError"] = ("Activité « {title} » à corriger : {detail}", "Activity “{title}” needs a fix: {detail}"),
        ["activityWarning"] = ("Activité « {title} » : {detail}", "Activity “{title}”: {detail}"),
        ["activityMediaMissing"] = ("Activité « {title} » : fichier introuvable ({file}).", "Activity “{title}”: missing file ({file})."),
        ["activityHidden"] = ("Une activité est attachée à une diapositive masquée : elle ne sera vue que par un lien.", "An activity is attached to a hidden slide: only a link leads to it."),
        ["bookMissing"] = ("Le livre de cette diapositive est introuvable : rattachez-le ou retirez-le.", "The book on this slide cannot be found: attach it again or remove it."),
        ["bookError"] = ("Livre « {title} » à corriger : {detail}", "Book “{title}” needs a fix: {detail}"),
        ["bookWarning"] = ("Livre « {title} » : {detail}", "Book “{title}”: {detail}"),
        ["bookMediaMissing"] = ("Livre « {title} » : page introuvable ({file}).", "Book “{title}”: missing page ({file})."),
        ["bookHidden"] = ("Un livre est attaché à une diapositive masquée : il ne sera vu que par un lien.", "A book is attached to a hidden slide: only a link leads to it."),
        ["dialogueMissing"] = ("Le dialogue de cette diapositive est introuvable : rattachez-le ou retirez-le.", "The dialogue on this slide cannot be found: attach it again or remove it."),
        ["dialogueError"] = ("Dialogue « {title} » à corriger : {detail}", "Dialogue “{title}” needs a fix: {detail}"),
        ["dialogueWarning"] = ("Dialogue « {title} » : {detail}", "Dialogue “{title}”: {detail}"),
        ["dialogueMediaMissing"] = ("Dialogue « {title} » : fichier introuvable ({file}).", "Dialogue “{title}”: missing file ({file})."),
        ["dialogueHidden"] = ("Un dialogue est attaché à une diapositive masquée : il ne sera vu que par un lien.", "A dialogue is attached to a hidden slide: only a link leads to it."),
        ["quizMissing"] = ("Le quiz de cette diapositive est introuvable : rattachez-le ou retirez-le.", "The quiz on this slide cannot be found: attach it again or remove it."),
        ["quizError"] = ("Quiz « {title} » à corriger : {detail}", "Quiz “{title}” needs a fix: {detail}"),
        ["quizWarning"] = ("Quiz « {title} » : {detail}", "Quiz “{title}”: {detail}"),
        ["quizMediaMissing"] = ("Quiz « {title} » : fichier introuvable ({file}).", "Quiz “{title}”: missing file ({file})."),
        ["quizHidden"] = ("Un quiz est attaché à une diapositive masquée : il ne sera vu que par un lien.", "A quiz is attached to a hidden slide: only a link leads to it."),
        ["quizTargetDeleted"] = ("La destination après le quiz a été supprimée : le module continuera à la diapositive suivante.", "The destination after the quiz was deleted: the module will go to the next slide."),
        ["noVisibleSlide"] = ("Aucune diapositive visible à publier.", "No visible slide to publish."),
        ["pathTooLong"] = ("Chemin de destination trop long pour Windows : {path}. Choisissez un dossier plus court.", "Destination path too long for Windows: {path}. Choose a shorter folder."),
    };

    public static IEnumerable<string> Codes => T.Keys;

    public static string Format(string lang, string code, IReadOnlyDictionary<string, string> args)
    {
        var tpl = T.TryGetValue(code, out var t) ? (lang.StartsWith("fr", StringComparison.OrdinalIgnoreCase) ? t.Fr : t.En) : code;
        foreach (var (k, v) in args) tpl = tpl.Replace("{" + k + "}", v, StringComparison.Ordinal);
        return tpl;
    }

    /// <summary>Durée des animations qui partent seules à l'arrivée sur la diapositive.</summary>
    internal static double AutoMs(JsonObject slide)
    {
        if ((bool?)slide["timing"]?["firstStepAutomatic"] != true || slide["timing"]?["main"]?[0]?["effects"] is not JsonArray l) return 0; double start = 0, end = 0;
        foreach (var e in l.OfType<JsonObject>()) { if ((string?)e["start"] == "afterPrevious") start = end; end = Math.Max(end, start + ((double?)e["delayMs"] ?? 0) + ((double?)e["durMs"] ?? 0)); }
        return end;
    }
}
