using System.Collections.Generic;
using System.Security;
using System.Text;

namespace Loriot.AddIn
{
    /// <summary>Type de contrôle RibbonX.</summary>
    public enum RibbonKind { Button, ToggleButton, SplitButton, Menu, DynamicMenu, Separator }

    /// <summary>Description statique d'une commande. Libellés de secours FR/EN (jury T-7) : utilisés tant que
    /// l'application n'a pas poussé `ui.state` (lancement paresseux).</summary>
    public sealed class RibbonCommand
    {
        public string Id = "";
        public string Group = "";
        public RibbonKind Kind = RibbonKind.Button;
        public bool Large;
        public int Lot = 1;                 // lot de livraison : > 1 ⇒ absent du ruban (getVisible = false)
        public string ImageKey = "";
        public string LabelFr = "";
        public string LabelEn = "";
        public string Keytip = "";
        public string? Parent;              // contrôle contenu dans un menu ou un bouton partagé
        public bool NeedsPresentation = true; // grisé sans présentation ouverte (l1a, état 3)
        public string ScreentipFr = "";
        public string ScreentipEn = "";
    }

    public sealed class RibbonGroup
    {
        public string Id = "";
        public string LabelFr = "";
        public string LabelEn = "";
        public string ImageKey = "";
        public string Keytip = "";
    }

    /// <summary>
    /// Catalogue du ruban (maquette l1a validée) : groupes dans l'ordre du travail — démarrer, navigation, voix,
    /// activités, vérifier, diffuser, IA. Source unique pour Ribbon.xml (généré à l'exécution), l'état de secours
    /// et les tests (keytips sans préfixe commun, §1.15).
    /// </summary>
    public static class RibbonModel
    {
        public const string Ns = "http://schemas.microsoft.com/office/2009/07/customui";
        public const string TabId = "omegiaTab";
        public const string TabLabel = "Omegia";
        /// <summary>Touche d'onglet provisoire sur deux caractères (§1.15) ; table définitive après le relevé P-01.</summary>
        public const string TabKeytip = "ZE";

        public static readonly RibbonGroup[] Groups =
        {
            new RibbonGroup { Id = "grpStart", LabelFr = "Démarrer", LabelEn = "Start", ImageKey = "house", Keytip = "ZD" },
            new RibbonGroup { Id = "grpNavigation", LabelFr = "Navigation", LabelEn = "Navigation", ImageKey = "sliders-horizontal", Keytip = "ZN" },
            new RibbonGroup { Id = "grpVoice", LabelFr = "Voix", LabelEn = "Voice", ImageKey = "waveform", Keytip = "ZV" },
            new RibbonGroup { Id = "grpActivities", LabelFr = "Activités", LabelEn = "Activities", ImageKey = "exam", Keytip = "ZA" },
            new RibbonGroup { Id = "grpVerify", LabelFr = "Vérifier", LabelEn = "Review", ImageKey = "play-circle", Keytip = "ZR" },
            new RibbonGroup { Id = "grpPublish", LabelFr = "Diffuser", LabelEn = "Share", ImageKey = "paper-plane-tilt", Keytip = "ZP" },
            new RibbonGroup { Id = "grpAi", LabelFr = "IA", LabelEn = "AI", ImageKey = "sparkle", Keytip = "ZI" },
        };

        private static RibbonCommand C(string id, string grp, string img, string fr, string en, string kt, bool large = false,
            int lot = 1, RibbonKind kind = RibbonKind.Button, string? parent = null, bool needsPres = true, string tipFr = "", string tipEn = "")
            => new RibbonCommand { Id = id, Group = grp, ImageKey = img, LabelFr = fr, LabelEn = en, Keytip = kt, Large = large, Lot = lot,
                Kind = kind, Parent = parent, NeedsPresentation = needsPres, ScreentipFr = tipFr, ScreentipEn = tipEn };

        public static readonly RibbonCommand[] Commands =
        {
            C("cmdHome", "grpStart", "house", "Accueil", "Home", "A", large: true, needsPres: false, tipFr: "Créer ou reprendre un travail", tipEn: "Create or resume work"),
            C("cmdProject", "grpStart", "archive", "Projet", "Project", "J", kind: RibbonKind.Menu),
            C("cmdProjectExport", "grpStart", "archive", "Exporter une archive…", "Export an archive…", "E", parent: "cmdProject"),
            C("cmdProjectImport", "grpStart", "archive", "Importer une archive…", "Import an archive…", "I", parent: "cmdProject", needsPres: false),
            C("cmdProjectHistory", "grpStart", "archive", "Historique des versions", "Version history", "H", parent: "cmdProject"),
            C("cmdPreferences", "grpStart", "gear-six", "Préférences", "Preferences", "F", needsPres: false),
            C("cmdHelp", "grpStart", "question", "Aide", "Help", "H", needsPres: false),

            C("cmdSlideSettings", "grpNavigation", "sliders-horizontal", "Réglages des diapositives", "Slide settings", "R", large: true,
                tipFr: "Ouvrez ou créez une présentation pour régler ses diapositives.", tipEn: "Open or create a presentation to set up its slides."),
            C("cmdModuleSettings", "grpNavigation", "tree-structure", "Réglages du module", "Module settings", "M"),
            C("cmdNavigationType", "grpNavigation", "signpost", "Navigation", "Navigation", "N"),
            C("cmdScenario", "grpNavigation", "path", "Parcours", "Path", "ZS", large: true, lot: 8, tipFr: "Dessiner le parcours de l'apprenant : déplacer et relier les diapositives, ajouter des choix, des conditions et des activités", tipEn: "Draw the learner's path: move and link slides, add choices, conditions and activities"),
            C("cmdLogic", "grpNavigation", "git-branch", "Règles", "Rules", "6", lot: 8, tipFr: "Variables et conditions : cours à plusieurs chemins, points, objets qui changent", tipEn: "Variables and conditions: courses with several paths, points, objects that change"),
            C("cmdSpeakers", "grpNavigation", "identification-card", "Intervenants", "Presenters", "7", lot: 8, tipFr: "Qui parle sur chaque diapositive : nom, photo, présentation", tipEn: "Who speaks on each slide: name, photo, introduction"),
            C("cmdDocuments", "grpNavigation", "paperclip", "Documents", "Documents", "D", lot: 8, tipFr: "Fichiers et liens que l'apprenant peut ouvrir à tout moment", tipEn: "Files and links the learner can open at any time"),

            C("cmdNarration", "grpVoice", "waveform", "Narration", "Narration", "O", large: true, lot: 2),
            C("cmdRecordVoice", "grpVoice", "microphone", "Enregistrer la voix", "Record voice", "V", lot: 2),
            C("cmdTts", "grpVoice", "user-sound", "Voix de synthèse", "Synthetic voice", "Y", lot: 2),
            C("cmdSubtitles", "grpVoice", "closed-captioning", "Sous-titres", "Subtitles", "T", lot: 2),

            C("cmdQuiz", "grpActivities", "exam", "Quiz", "Quiz", "Q", large: true, lot: 3, tipFr: "Créer ou modifier le quiz de la diapositive", tipEn: "Create or edit the quiz on the slide"),
            C("cmdDialogue", "grpActivities", "chats-circle", "Dialogue", "Dialogue", "G", large: true, lot: 4, tipFr: "Créer ou modifier le dialogue à choix de la diapositive", tipEn: "Create or edit the branching dialogue on the slide"),
            C("cmdActivity", "grpActivities", "puzzle-piece", "Activité", "Activity", "C", large: true, lot: 3, tipFr: "Créer ou modifier l'activité interactive de la diapositive", tipEn: "Create or edit the interactive activity on the slide"),
            C("cmdBook", "grpActivities", "book-open", "Livre", "Book", "2", large: true, lot: 7, tipFr: "Transformer un PDF, un document Word ou une présentation en livre à feuilleter, dans la diapositive", tipEn: "Turn a PDF, a Word document or a presentation into a flip book, in the slide"),
            C("cmdCapture", "grpActivities", "record", "Capture vidéo", "Video capture", "K", lot: 6, tipFr: "Filmer l'écran ou la caméra, puis placer la vidéo dans la diapositive", tipEn: "Film the screen or the camera, then place the video in the slide"),
            C("cmdWebPage", "grpActivities", "globe-simple", "Page web", "Web page", "W", lot: 8, tipFr: "Adresse, fichier HTML ou code d'intégration, dans la diapositive ou dans une fenêtre", tipEn: "Address, HTML file or embed code, in the slide or in a window"),
            C("cmdResources", "grpActivities", "images", "Ressources", "Resources", "5", lot: 8, tipFr: "Icônes libres et vos propres images, à insérer dans la diapositive", tipEn: "Free icons and your own pictures, to insert in the slide"),
            C("cmdAttach", "grpActivities", "link", "Joindre un contenu…", "Attach content…", "L", lot: 3),

            C("cmdPreview", "grpVerify", "play-circle", "Aperçu", "Preview", "U", large: true, kind: RibbonKind.SplitButton, tipFr: "Lancer l'aperçu", tipEn: "Start the preview"),
            C("cmdPreviewFromCurrent", "grpVerify", "play-circle", "Depuis cette diapositive", "From this slide", "C", parent: "cmdPreview"),
            C("cmdPreviewSelection", "grpVerify", "play-circle", "Diapositives sélectionnées", "Selected slides", "S", parent: "cmdPreview"),
            C("cmdPreviewAll", "grpVerify", "play-circle", "Tout le module", "Whole module", "T", parent: "cmdPreview"),
            C("mnuDevice", "grpVerify", "", "Appareil", "Device", "A", kind: RibbonKind.Menu, parent: "cmdPreview"),
            C("tglDeviceDesktop", "grpVerify", "", "Ordinateur", "Computer", "O", kind: RibbonKind.ToggleButton, parent: "mnuDevice"),
            C("tglDeviceTablet", "grpVerify", "", "Tablette", "Tablet", "B", kind: RibbonKind.ToggleButton, parent: "mnuDevice"),
            C("tglDevicePhone", "grpVerify", "", "Téléphone", "Phone", "P", kind: RibbonKind.ToggleButton, parent: "mnuDevice"),
            C("cmdFidelity", "grpVerify", "gauge-exact", "Fidélité", "Fidelity", "I", large: true),
            C("cmdCheck", "grpVerify", "list-checks", "Contrôler", "Check", "X"),
            C("cmdAltText", "grpVerify", "image", "Descriptions", "Descriptions", "8", lot: 8, tipFr: "Décrire les images pour les personnes qui ne les voient pas", tipEn: "Describe pictures for people who cannot see them"),
            C("cmdReading", "grpVerify", "list-numbers", "Ordre de lecture", "Reading order", "9", lot: 8, tipFr: "Choisir l'ordre dans lequel un lecteur d'écran annonce les objets", tipEn: "Choose the order in which a screen reader announces the objects"),
            C("cmdReview", "grpVerify", "chat-text", "Relecture", "Remarks", "4", lot: 8, tipFr: "Envoyer une version à relire et rassembler les remarques, sans serveur", tipEn: "Send a review copy and gather the remarks, without a server"),
            C("cmdSkin", "grpVerify", "paint-brush-broad", "Habillage", "Player skin", "B", lot: 8, tipFr: "Couleurs, logo et disposition du lecteur autour des diapositives", tipEn: "Colours, logo and layout of the player around the slides"),

            C("cmdPublish", "grpPublish", "paper-plane-tilt", "Publier", "Publish", "P", large: true),
            C("cmdCourseVideo", "grpPublish", "record", "Cours en vidéo", "Course as video", "1", lot: 6, tipFr: "Enregistrer tout le cours, narration et animations comprises, dans un fichier MP4", tipEn: "Save the whole course, narration and animations included, to an MP4 file"),
            C("cmdTranslate", "grpPublish", "globe-simple", "Traduire", "Translate", "3", lot: 7, tipFr: "Exporter tous les textes du cours pour les faire traduire, puis créer le cours dans l'autre langue", tipEn: "Export all the texts of the course for translation, then create the course in the other language"),
            C("cmdAssistant", "grpAi", "sparkle", "Assistant", "Assistant", "S", large: true, lot: 8, tipFr: "Brouillon de cours et aide à la rédaction, avec le moteur d'IA de votre choix ; aucun par défaut", tipEn: "Course draft and writing help, with the AI engine of your choice; none by default"),
        };

        /// <summary>Lot actuellement livré : commandes d'un lot supérieur absentes (D-12, l1a).</summary>
        public static readonly int[] DeliveredLots = { 1, 2, 3, 4, 6, 7, 8 };
        public static bool Delivered(int lot) => System.Array.IndexOf(DeliveredLots, lot) >= 0;

        public static RibbonCommand? Find(string id)
        {
            foreach (var c in Commands) if (c.Id == id) return c;
            return null;
        }

        public static bool GroupVisibleByDefault(string groupId)
        {
            foreach (var c in Commands) if (c.Group == groupId && Delivered(c.Lot)) return true;
            return false;
        }

        /// <summary>Construit le XML RibbonX. Tous les états passent par des rappels (le cache décide).</summary>
        public static string BuildXml()
        {
            var sb = new StringBuilder();
            sb.Append("<customUI xmlns=\"").Append(Ns).Append("\" onLoad=\"OnRibbonLoad\" loadImage=\"LoadImage\">");
            sb.Append("<ribbon><tabs><tab id=\"").Append(TabId).Append("\" label=\"").Append(TabLabel)
              .Append("\" keytip=\"").Append(TabKeytip).Append("\">");
            foreach (var g in Groups)
            {
                sb.Append("<group id=\"").Append(g.Id).Append("\" getLabel=\"GetLabel\" getImage=\"GetImage\" getVisible=\"GetVisible\" keytip=\"")
                  .Append(g.Keytip).Append("\">");
                foreach (var c in Commands)
                    if (c.Group == g.Id && c.Parent == null) AppendControl(sb, c);
                sb.Append("</group>");
            }
            sb.Append("</tab></tabs></ribbon></customUI>");
            return sb.ToString();
        }

        private static string Common(RibbonCommand c, bool withImage)
        {
            var s = " id=\"" + c.Id + "\" getLabel=\"GetLabel\" getVisible=\"GetVisible\" getEnabled=\"GetEnabled\" keytip=\"" + SecurityElement.Escape(c.Keytip) + "\"";
            if (withImage) s += " getImage=\"GetImage\"";
            return s;
        }

        private static void AppendControl(StringBuilder sb, RibbonCommand c)
        {
            var tips = " getScreentip=\"GetScreentip\" getSupertip=\"GetSupertip\"";
            var size = c.Parent == null ? (c.Large ? " size=\"large\"" : " size=\"normal\"") : "";
            switch (c.Kind)
            {
                case RibbonKind.Button:
                    sb.Append("<button").Append(Common(c, c.ImageKey.Length > 0)).Append(size).Append(tips).Append(" onAction=\"OnAction\"/>");
                    break;
                case RibbonKind.ToggleButton:
                    sb.Append("<toggleButton").Append(Common(c, c.ImageKey.Length > 0)).Append(size).Append(" getPressed=\"GetPressed\" onAction=\"OnToggle\"/>");
                    break;
                case RibbonKind.DynamicMenu:
                    sb.Append("<dynamicMenu").Append(Common(c, true)).Append(size).Append(tips).Append(" getContent=\"GetContent\" invalidateContentOnDrop=\"true\"/>");
                    break;
                case RibbonKind.Menu:
                    sb.Append("<menu").Append(Common(c, c.ImageKey.Length > 0)).Append(size).Append(">");
                    foreach (var child in Commands) if (child.Parent == c.Id) AppendControl(sb, child);
                    sb.Append("</menu>");
                    break;
                case RibbonKind.SplitButton:
                    sb.Append("<splitButton id=\"").Append(c.Id).Append("Split\" getVisible=\"GetVisible\" getEnabled=\"GetEnabled\" keytip=\"").Append(c.Keytip).Append("\"").Append(size).Append(">");
                    sb.Append("<button id=\"").Append(c.Id).Append("\" getLabel=\"GetLabel\" getImage=\"GetImage\"").Append(tips).Append(" onAction=\"OnAction\"/>");
                    sb.Append("<menu id=\"").Append(c.Id).Append("Menu\">");
                    foreach (var child in Commands) if (child.Parent == c.Id) AppendControl(sb, child);
                    sb.Append("</menu></splitButton>");
                    break;
            }
        }
    }
}
