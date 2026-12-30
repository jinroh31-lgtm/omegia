<p align="center"><img src="docs/omegia.svg" alt="" width="96"></p>

# Omegia

Omegia est un atelier de création d'e-learning pour Windows 10 et 11. Il ajoute un onglet à PowerPoint : on part de ses diapositives, on y ajoute voix, quiz et activités, puis on publie un module qui s'ouvre dans un navigateur ou sur une plateforme de formation.

![Module publié avec son plan](docs/captures/habillage-plan.png)

## Installer

1. Téléchargez `Omegia-Setup-x.y.z.exe` dans les [versions publiées](../../releases/latest).
2. Fermez PowerPoint et lancez le fichier. Il s'installe pour votre compte, sans droit administrateur.
3. Ouvrez une présentation dans PowerPoint : l'onglet **Omegia** est à la fin du ruban.

L'installateur n'est pas signé. Windows peut afficher « Windows a protégé votre ordinateur » : cliquez sur **Informations complémentaires**, puis sur **Exécuter quand même**. L'empreinte SHA-256 est donnée avec chaque version pour vérifier le fichier.

**Il faut :** Windows 10 ou 11 en 64 bits, PowerPoint de bureau (pas la version web) et le composant Microsoft Edge WebView2, déjà présent sur Windows 11 et sur la plupart des Windows 10. Omegia a été essayé avec PowerPoint de Microsoft 365 en 64 bits ; les autres éditions n'ont pas été vérifiées.

Pour désinstaller : Paramètres de Windows, Applications, Omegia. Vos présentations, vos projets et vos modules restent en place. Les modèles d'IA téléchargés restent dans `%LOCALAPPDATA%\loriot` ; supprimez ce dossier pour libérer la place.

## Apprendre

- **Cours d'accueil** : dix minutes, fait avec Omegia. Il s'ouvre au premier démarrage et se retrouve dans l'accueil et dans l'aide.
- **Guide complet** : [en ligne](docs/aide/guide.md), [en PDF](docs/aide/Guide-Omegia.pdf), en anglais ([online](docs/aide/guide.en.md), [PDF](docs/aide/Omegia-Guide.pdf)), et hors ligne dans l'application avec une recherche (onglet Omegia, **Aide**).

![Le cours d'accueil](docs/captures/cours-accueil.png)

L'interface, le cours et le guide existent en français et en anglais : Omegia suit la langue de PowerPoint, ou votre choix dans les Préférences.

## Ce qu'on peut faire

| Domaine | Contenu |
|---|---|
| Diapositives | Animations, transitions, déclencheurs, graphiques, tableaux, SmartArt, WordArt, équations, sons et vidéos |
| Contenus | Quiz (types de questions variés, barème, embranchements, import de tableau), quatorze modèles d'activités (dont page à faire défiler, tri, jeu à points et simulation de logiciel), dialogues à choix, livres à feuilleter, pages web, documents joints |
| Voix et vidéo | Enregistrement synchronisé, voix de synthèse de Windows, caméra, capture et montage d'écran, sous-titres, cours exporté en MP4 |
| Parcours | Schéma à blocs : diapositives à déplacer et à relier, choix, conditions, messages, tirage au sort, fins ; variables et règles |
| Présentation | Habillage du lecteur, intervenants, plan avec vignettes, notes, glossaire, filigrane |
| Langues | Traduction d'un cours et module unique en plusieurs langues (lecteur en français et en anglais) |
| Travail à plusieurs | Version à relire et remarques rassemblées sans serveur, archive de projet, historique |
| Ressources | Plus de 1 400 icônes libres à recolorer, recherche dans ses propres dossiers |
| Accessibilité | Descriptions d'images, ordre de lecture, clavier, contrastes, sous-titres réglables par l'apprenant |
| Publication | Dossier HTML5, SCORM 1.2, SCORM 2004 (2e, 3e et 4e éditions), xAPI, cmi5, AICC, mot de passe, dépôt sur un serveur (SFTP, FTPS, FTP), exécutable Windows, export des quiz et activités en H5P |

| | |
|---|---|
| ![Onglet Omegia](docs/captures/onglet.png) | ![Montage vidéo](docs/captures/montage.png) |
| ![Parcours](docs/captures/parcours.png) | ![Règles](docs/captures/logique-regles.png) |
| ![Dialogue](docs/captures/dlg.png) | ![Livre](docs/captures/livre-tourne.png) |
| ![Relecture](docs/captures/relecture.png) | ![Habillage](docs/captures/habillage-editeur.png) |
| ![Graphiques 3D](docs/captures/graphiques-3d.png) | ![Aperçu image par image](docs/captures/image-par-image.png) |
| ![Activité](docs/captures/act-gallery.png) | ![Ordre de lecture](docs/captures/lecture.png) |

## Intelligence artificielle, si vous le voulez

Rien n'est activé à l'installation. L'assistant peut proposer un plan, des questions, une traduction ou des descriptions d'images avec un moteur installé chez vous (Ollama, LM Studio et autres serveurs compatibles) ou avec un service en ligne dont vous donnez la clé. La transcription et la création d'images peuvent se faire sur l'ordinateur ; les modèles sont téléchargés à votre demande (jusqu'à environ 7 Go pour les images).

Omegia n'envoie aucune statistique. Il n'utilise le réseau que pour ce que vous lui demandez.

## État du projet

Version 1.4.0 : complète pour un usage courant, encore jeune. Avant de publier un cours important, faites un essai sur votre plateforme.

**Essayé sur de vraies plateformes :** Moodle 5.2 avec un compte d'étudiant (SCORM 1.2, SCORM 2004 2e, 3e et 4e éditions, AICC, H5P : ouverture, reprise, réponses, note, achèvement) ; base de suivi xAPI de référence de l'ADL (reprise, réponses, réussite, fermeture).

**Pas encore essayé en conditions réelles :** cmi5 avec une vraie plateforme, services d'IA en ligne, lecture des vidéos en ligne.

**Limites connues :**
- cartes géographiques des graphiques gardées en image ;
- épaisseur des formes 3D non dessinée, certains effets de lumière approchés ;
- langues écrites de droite à gauche : le lecteur n'est pas mis en miroir ;
- protection par dates ou par sites : dissuasive, un utilisateur averti peut la contourner.

Un problème ? Ouvrez un [ticket](../../issues) avec la version de Windows et de PowerPoint. Ne joignez pas de présentation confidentielle.

## Compiler

Sous Linux, avec le SDK .NET 8.0.400, Node.js 22 et NSIS :

```bash
cd src/web && npm ci && cd ..
npm --prefix web run typecheck
dotnet test Loriot.sln -c Release
bash scripts/publish-win-x64.sh     # application et complément → out/deploy/<version>
bash scripts/package-deploy.sh      # archive et empreintes → dist/
bash scripts/package-setup.sh       # installateur → dist/Omegia-Setup-<version>.exe
```

Certains tests ont besoin de Chrome, d'autres du lecteur déjà construit (`node src/web/scripts/build-player.mjs`). « Loriot » est le nom interne du code.

| Dossier | Rôle |
|---|---|
| `src/dotnet` | Application (WPF), complément PowerPoint, lecture des fichiers PPTX, publication |
| `src/web` | Lecteur des modules et fenêtres de l'application (TypeScript) |
| `src/aide`, `src/tutoriel` | Guide de l'utilisateur et cours d'accueil, avec leurs scripts |
| `design` | Couleurs, polices, icônes, logo |

## Licence

Code sous [licence MIT](LICENSE). Les éléments tiers et leurs licences sont dans [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).

Projet personnel et indépendant, sans lien avec Microsoft. PowerPoint et Windows sont des marques de Microsoft.
