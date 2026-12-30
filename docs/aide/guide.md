# Guide d'Omegia

[Version PDF](Guide-Omegia.pdf) · [English](guide.en.md)

Omegia transforme une présentation PowerPoint en module e-learning. Ce guide suit l'ordre de travail habituel : préparer, enrichir, vérifier, publier. Pour débuter, suivez plutôt le cours « Premiers pas avec Omegia » : il dure dix minutes et s'ouvre depuis la fenêtre Aide ou depuis l'accueil.

## Démarrer

### Ce qu'il faut

- Windows 10 ou 11 en 64 bits.
- PowerPoint installé sur l'ordinateur. La version web ne suffit pas.
- Microsoft Edge WebView2, déjà présent sur Windows 11 et sur la plupart des Windows 10.

Omegia fonctionne sans compte et sans connexion.

### Ouvrir Omegia

Deux chemins mènent au même endroit :

- dans PowerPoint, l'onglet **Omegia**, à la fin du ruban ;
- dans le menu Démarrer de Windows, l'application **Omegia**. Elle ouvre l'accueil, qui permet aussi de créer un quiz, une activité, un dialogue, un livre ou une vidéo sans présentation.

![L'onglet Omegia dans PowerPoint](images/ruban.png)

### Créer un premier module

1. Ouvrez une présentation déjà enregistrée sur l'ordinateur.
2. Dans l'onglet **Omegia**, cliquez sur **Aperçu**. Le module s'affiche.
3. Fermez l'aperçu et cliquez sur **Publier**.
4. Gardez la destination **Dossier (HTML5)**, puis cliquez sur **Publier**.
5. Cliquez sur **Lancer le module** pour l'ouvrir dans votre navigateur.

### Où sont rangés les fichiers

| Élément | Contenu |
|---|---|
| `Cours.pptx` | Vos diapositives, vos animations et vos notes |
| `Cours.loriot` (dossier) | Quiz, voix, activités, réglages et historique |
| `Cours - module` (dossier) | Le module publié |

Gardez la présentation et son dossier `.loriot` au même endroit, avec le même nom. Pour déplacer un cours, passez par **Projet > Exporter une archive**.

## Régler le parcours

### Réglages des diapositives

Cette fenêtre montre tout le cours dans un tableau. Sélectionnez une ou plusieurs lignes : les réglages de droite s'appliquent à toutes.

![Réglages des diapositives](images/reglages.png)

- **Titre dans le plan** remplace le titre de la diapositive dans le plan du module.
- **Mode d'avancement** : au clic, automatique après une durée, ou les deux. **Aucun** oblige à passer par un lien ou un bouton de la diapositive.
- **Diapositive masquée** la retire du plan et de l'enchaînement. Un lien peut encore y mener.
- **Verrouiller la navigation jusqu'à la fin** empêche de passer à la suite avant la fin de la diapositive.
- **Destination de « Suivant »** crée un chemin différent de l'ordre des diapositives.

### Réglages du module

- **Navigation** : *Libre* laisse l'apprenant aller où il veut. *Limitée* le fait avancer pas à pas, avec retour possible sur ce qu'il a vu. *En avant seulement* demande d'avoir vu chaque diapositive.
- **Reprise** : proposée, automatique ou désactivée quand l'apprenant revient.
- **Achèvement** : part des diapositives à voir pour que le module soit terminé.
- **Réussite du module** : tous les quiz notés réussis, ou une moyenne à atteindre. Un quiz peut servir de **pré-test** : le réussir achève le module.
- D'autres cases règlent les miniatures du plan, les notes visibles par l'apprenant, le choix de la vitesse et le passage par étape d'animation.

### Parcours : le schéma du cours

**Parcours** montre le cours sous forme de schéma. Chaque diapositive est un bloc, relié au suivant par un trait. Vous déplacez les blocs, vous changez les liens et vous intercalez des choix ou des conditions.

![Un parcours avec un choix, un quiz et une condition](images/parcours.png)

1. À la première ouverture, le schéma reprend l'ordre actuel de vos diapositives.
2. Glissez un bloc depuis la gauche. Lâché sur un trait, il s'intercale.
3. Pour relier deux blocs, tirez un trait depuis le point à droite du premier jusqu'au second. Lâché dans le vide, le trait propose d'ajouter un bloc.
4. Cliquez sur un bloc pour le régler à droite. **Mène à** permet aussi de choisir la suite dans une liste.
5. Cliquez sur **Essayer** : le cours se joue à droite et le bloc atteint est entouré.

Les blocs :

- **Choix de l'apprenant** pose une question ; chaque réponse ouvre une voie.
- **Message** affiche un texte avant de continuer.
- **Condition** envoie vers « Oui » ou « Non » selon la note d'un quiz, une diapositive vue ou une variable.
- **Points et variables** ajoute des points ou retient une information.
- **Au hasard** tire une voie au sort, en commençant par celles qui n'ont pas été vues.
- **Fin** arrête le parcours et transmet le résultat. Il peut y en avoir plusieurs, réussies ou non.
- **Quiz, Activité, Dialogue, Livre** créent le contenu et sa diapositive dans PowerPoint. Un quiz et un dialogue ont deux sorties, « Réussi » et « Échoué ».

Déplacer un bloc ne change pas l'ordre des diapositives dans PowerPoint. Le schéma s'applique au cours dès votre première modification ; décochez **Utiliser ce parcours dans le cours** pour revenir à l'ordre des diapositives. Avec **Suivre le chemin prévu**, l'apprenant ne peut pas sauter d'étapes par le plan.

Dans un parcours, le module est achevé quand l'apprenant atteint une fin. Seuls les quiz rencontrés comptent dans la note. La liste **À revoir** signale les blocs que rien n'atteint et les sorties sans suite.

Au clavier : Tab passe d'un bloc à l'autre, les flèches le déplacent, Entrée ouvre ses réglages, Suppr le retire. Ctrl et la molette changent l'échelle.

### Règles : variables et conditions

**Règles** sert aux cours à plusieurs chemins : retenir une réponse, compter des points, montrer un objet au bon moment.

1. Cochez **Utiliser les variables et conditions dans ce cours**.
2. Dans **Variables**, créez ce que le cours doit retenir : un nombre, un texte, ou oui ou non.
3. Dans **Règles**, choisissez un événement (« Quand »), une condition facultative (« Si ») et une action (« Alors »).
4. Cliquez sur **Essayer** pour tester la diapositive et suivre la valeur des variables.

![Une règle sur une diapositive](images/regles.png)

Pour afficher une variable, écrivez son nom entre doubles accolades dans un texte PowerPoint, par exemple `{{Score}}`. L'onglet **Aspects** change la couleur ou la taille d'un objet quand on le survole ou quand on clique dessus.

### Intervenants

Créez une fiche par personne : nom, fonction, présentation, photo. Choisissez ensuite qui parle sur chaque diapositive. Le nom et la photo s'affichent en haut du lecteur.

### Documents et glossaire

**Documents** joint des fichiers et des liens que l'apprenant ouvre à tout moment. Les fichiers sont copiés dans le projet. **Vérifier les liens** signale les pages qui n'existent plus.

Dans la même fenêtre, le **Glossaire** réunit les termes du cours et leur définition. L'apprenant les lit par ordre alphabétique, avec une recherche à partir de sept termes.

## Ajouter une voix

### Écrire le script

Le script d'une diapositive est le texte de ses notes PowerPoint. Vous pouvez aussi le modifier dans la fenêtre **Narration** : il est réécrit dans PowerPoint quand vous enregistrez.

### Enregistrer sa voix

1. Cliquez sur **Enregistrer la voix** et choisissez votre micro. Le niveau doit indiquer « correct ». **Faire un essai** vous enregistre quatre secondes, puis vous fait entendre le résultat.
2. Cliquez sur **Démarrer** et parlez.
3. Appuyez sur **Espace** pour faire apparaître l'étape d'animation suivante, puis pour passer à la diapositive suivante. Omegia retient ces moments.
4. Cliquez sur **Arrêter et garder**.

La caméra peut vous filmer en même temps. La vidéo s'affiche à côté des diapositives ou dans un coin.

### Utiliser une voix de synthèse

**Voix de synthèse** lit le script avec une voix installée dans Windows. Rien n'est envoyé sur internet. Le **dictionnaire de prononciation** corrige les sigles et les noms propres. Pour ajouter une voix, ouvrez les paramètres de Windows, **Heure et langue**, puis **Voix**.

### Régler la frise

![La fenêtre Narration et sa frise](images/narration.png)

La frise montre les animations, la voix et les sous-titres. Glissez une animation pour changer son moment. Sélectionnez un son pour régler son volume, ses fondus ou la réduction du bruit. **Retoucher** supprime un passage sans modifier l'enregistrement d'origine.

- **Caler à l'écoute** : écoutez la voix et appuyez sur **Espace** à chaque étape.
- **Importer des sons** : un fichier par diapositive, ou bout à bout.
- **Fond sonore** : une musique qui baisse quand la voix parle.
- **Reprendre de PowerPoint** : récupère une narration déjà enregistrée dans PowerPoint.

### Ajouter des sous-titres

**Créer depuis le script** découpe le texte en sous-titres. **Transcrire la voix** écrit ce qui est dit, avec un modèle téléchargé une fois à votre demande et utilisé sur votre ordinateur. Relisez toujours le résultat. Les fichiers WebVTT s'importent et s'exportent.

## Ajouter des contenus

Un contenu occupe une diapositive entière. Il se place sur une nouvelle diapositive ou à la place de celle qui est affichée. **Joindre un contenu** rattache un fichier créé à part.

### Quiz

![L'éditeur de quiz](images/quiz.png)

1. Placez-vous sur la diapositive qui précède, puis cliquez sur **Quiz**.
2. Ajoutez vos questions avec **+ Question**.
3. Dans **Résultats**, réglez le seuil de réussite et ce que voit l'apprenant.
4. Cliquez sur **Essayer le quiz**, puis sur **Enregistrer**.

| Type de question | Ce que fait l'apprenant |
|---|---|
| Choix unique, choix multiples, vrai ou faux | Coche une ou plusieurs réponses |
| Réponse courte, numérique | Écrit un mot ou un nombre |
| Remise en ordre, association, classement | Déplace des éléments |
| Texte à trous | Écrit, choisit dans une liste ou place des mots |
| Zones sur image | Clique au bon endroit |
| Échelle d'accord, rédaction | Donne son avis, sans note |
| Information | Lit un texte entre deux questions |

Les questions se rangent en **groupes** : un groupe peut en tirer quelques-unes au hasard. Chaque question a son barème, ses tentatives, son temps limite et ses commentaires. **Importer un tableau** ajoute des questions préparées dans un tableur ; partez du **Modèle de tableau**. **Exporter en PDF** crée une version papier.

### Activité

![L'éditeur d'activité](images/activite.png)

Quatorze modèles sont proposés : page à faire défiler, volets, onglets, cartes à retourner, étapes, cycle, image commentée, frise chronologique, galerie, lexique, niveaux, tri par catégories, jeu à points et simulation de logiciel. Changer de modèle garde vos textes.

- **Page à faire défiler** : des blocs de texte, d'images et de sons lus à la suite, à l'aise sur un téléphone. Un bloc compte comme lu quand sa fin est passée à l'écran.
- **Tri par catégories** : donnez à chaque élément sa catégorie. Deux catégories au moins sont nécessaires.
- **Jeu à points** : chaque question a un thème et une valeur.
- **Simulation** : ajoutez une capture d'écran par étape, puis tracez l'endroit où cliquer. Vous pouvez aussi demander un texte à saisir.

### Réutiliser un quiz ou une activité ailleurs

**Exporter en H5P**, dans la fenêtre du quiz ou de l'activité, crée un fichier que Moodle et d'autres plateformes savent importer et modifier. La plateforme doit déjà posséder les types de contenu H5P. Omegia liste ce qui n'a pas d'équivalent : zones sur une image, réponses rédigées, échelles, jeu à points, simulation. Le barème n'est pas repris.

Si la plateforme refuse le fichier, exportez à nouveau en choisissant le type **H5P, plateforme plus ancienne**.

### Dialogue

![L'éditeur de dialogue](images/dialogue.png)

Un dialogue est une suite de scènes. Dans chacune, un personnage parle et l'apprenant choisit une réponse. Glissez la pastille d'une réponse vers une scène pour les relier. Chaque réponse peut valoir des points, et chaque fin peut être réussie ou à reprendre. Les personnages sont dessinés dans Omegia ou créés à partir de photos ; dans ce cas, demandez l'accord écrit des personnes.

### Livre

![L'éditeur de livre](images/livre.png)

Un PDF, un document Word ou une présentation devient un livre à feuilleter, avec sommaire et recherche. Si le document est numérisé, il ne contient que des images : décrivez les pages pour les personnes qui ne les voient pas.

### Capture vidéo

Choisissez ce que vous voulez filmer : l'écran, la caméra ou les deux. Pour chaque appareil, Omegia indique ce que c'est et vous prévient quand un choix pose problème, par exemple la caméra infrarouge de Windows. **Faire un essai** vérifie le micro et les haut-parleurs.

Sous le micro, **Son de l'ordinateur** propose **Le garder** ou **Ne pas le garder**. Gardé, il a sa propre piste au montage : vous réglez son volume sans toucher à votre voix. Windows demande le son en même temps que l'écran : activez « Partager l'audio système » dans sa fenêtre.

Pendant la capture, la fenêtre se réduit à un aperçu : ce qui est filmé, le niveau de la voix et celui de l'ordinateur, les commandes. La vidéo ne la montre pas. `Ctrl + Maj + F9` met en pause et `Ctrl + Maj + F10` arrête. Les clics et les raccourcis deviennent des annotations modifiables ; les textes que vous tapez ne sont jamais relevés.

### Monter la vidéo

![Le montage](images/montage.png)

La fenêtre a quatre zones : la bibliothèque à gauche, l'image au centre, les réglages de l'objet choisi à droite, les pistes en bas. Tirez un élément de la bibliothèque vers une piste ou sur l'image, ou cliquez dessus pour le poser à la tête de lecture.

- **Médias** : vidéos, images et sons importés, voix enregistrée pendant que l'image défile.
- **Textes, Repères, Effets** : titres, flèches, cadres, numéros, projecteur, flou pour cacher un passage, zoom.
- **Sous-titres** : écrits à la main, importés ou tirés de la voix.

Dans la frise, tirez un clip pour le déplacer, un bord pour le raccourcir, un coin pour un fondu, la ligne du volume pour le régler. Une transition de l'onglet **Effets** se pose sur une coupe. Le menu `…` d'une piste permet de l'ajouter, de la renommer, de la masquer ou de la verrouiller.

Pour enlever un passage, appuyez sur `S` à son début et à sa fin, choisissez le morceau, puis `Suppr` : la suite se referme. **Couper les silences** trouve les blancs et vous laisse choisir ceux à retirer. La capture d'origine n'est jamais modifiée.

| Touche | Effet |
|---|---|
| `Espace` | Lire ou mettre en pause |
| `J`, `K`, `L` | Une seconde en arrière, pause, lire plus vite |
| `←` et `→` | Une image en arrière ou en avant |
| `Maj` + `←` ou `→` | Une seconde |
| `Ctrl` + `←` ou `→` | Coupe précédente, suivante |
| `Alt` + `←` ou `→` | Décaler l'objet choisi d'une image |
| `S` | Scinder |
| `C` et `V` | Outil ciseaux, outil flèche |
| `I` et `O` | Début et fin du passage |
| `Suppr` | Retirer et refermer |
| `Maj + Suppr` | Retirer en laissant le vide |
| `Q` et `W` | Couper ce qui précède, ce qui suit |
| `Z`, `G`, `M` | Zoom, arrêt sur image, repère |
| `Ctrl + D` | Dupliquer |
| `+`, `-` et `0` | Zoom de la frise, tout voir |

Le bouton `?` montre la liste complète. `Ctrl` + molette agrandit la frise ou l'image, selon l'endroit où se trouve la souris. **Exporter** enregistre un fichier, ou place la vidéo dans la diapositive.

### Page web

Trois sources sont possibles : une adresse, un fichier HTML ou un code d'intégration. Cliquez sur **Vérifier l'adresse** : certaines pages refusent d'être affichées dans une autre, il faut alors choisir **Dans une nouvelle fenêtre**. Une vidéo en ligne se lit dans un module publié sur un site, pas dans un module ouvert depuis l'ordinateur.

### Ressources

![La fenêtre Ressources](images/ressources.png)

**Ressources** propose plus de 1 400 icônes libres. Cherchez en français (« maison », « école »), choisissez une couleur et cliquez : l'icône arrive dans la diapositive. L'onglet **Mes fichiers** retrouve les images et les sons de vos propres dossiers, sans les copier. Notez-y la source ou la licence de chaque fichier.

## Vérifier

### Aperçu

L'aperçu montre le module tel que le verra l'apprenant. La flèche du bouton permet de partir de la diapositive actuelle, de choisir quelques diapositives ou de simuler une tablette ou un téléphone.

Omegia lit le fichier enregistré. Après une modification dans PowerPoint, enregistrez, puis cliquez sur **Actualiser l'aperçu**.

**Image par image** ouvre une barre sous l'aperçu. Déplacez le curseur, avancez ou reculez d'une image (touches fléchées), ou lisez au ralenti jusqu'à un dixième de la vitesse. Les étapes au clic s'enchaînent et les sons se taisent. Un nouveau clic sur le bouton referme la barre.

### Fidélité

Ce rapport dit comment chaque objet est repris. **Exact** : identique. **Approché** : une petite différence est possible. **En repli** : l'objet est affiché comme une image fournie par PowerPoint.

### Contrôler

Omegia cherche les oublis : lien cassé, question sans bonne réponse, image sans description, sous-titres absents. Une **erreur bloquante** empêche la publication. Un **avertissement** la permet.

### Accessibilité

- **Descriptions** : écrivez en une phrase ce que montre chaque image. Une image qui n'apporte rien se marque **Décorative**.
- **Ordre de lecture** : numérotez les objets dans l'ordre où ils doivent être lus. **Écouter** fait entendre le résultat.
- Suivez ensuite votre module au clavier seul, une fois en entier.

![La fenêtre Ordre de lecture](images/ordre-de-lecture.png)

### Habillage

![L'habillage du lecteur](images/habillage.png)

La fenêtre montre votre vrai cours : chaque choix s'y voit aussitôt.

- **Thème** : onze thèmes prêts, couleurs, image ou motif de fond, marge, coins arrondis et ombre de la diapositive, police et taille des textes. Omegia signale un contraste insuffisant et propose une couleur proche.
- **Fenêtre** : neuf dispositions de départ, barre de titre, vidéo de l'intervenant. **Créer une disposition à partir de celle-ci** garde vos choix sous un nom ; une diapositive peut avoir la sienne.
- **Sommaire** : à gauche, à droite, en haut, en bas, avec un bouton ou absent. Miniatures affichées ou non, petites ou grandes ; numéros, coches, recherche, avancement, largeur, ouvert ou replié au départ.
- **Commandes** : barre en bas, en haut, flottante ou qui s'efface pendant la lecture ; Précédent et Suivant sur les côtés ; forme, taille et noms des boutons ; progression.
- **Logo et écrans** : emplacement et taille du logo, liens, écran de début, écran de fin.
- **Textes** : les mots du lecteur, par exemple « Sommaire » au lieu de « Plan ».

Précédent, Suivant et les sous-titres ne peuvent pas être retirés. Sur un téléphone, le sommaire redevient un bouton et la barre reste fixe.

### Relecture

**Relecture** sert à faire valider un module sans serveur.

1. Cliquez sur **Créer une version à relire** et envoyez le fichier ZIP obtenu.
2. Le relecteur l'extrait, ouvre `index.html` et écrit ses remarques avec le bouton **Remarques** du lecteur.
3. Il enregistre son fichier de remarques et vous le renvoie.
4. Cliquez sur **Importer des remarques**. Elles s'affichent diapositive par diapositive ; cochez **Traitée** au fur et à mesure.

La version à relire n'est pas protégée par votre mot de passe : ne l'envoyez qu'aux personnes concernées.

## Publier

![La fenêtre Publier](images/publier.png)

### Choisir la destination

| Destination | Quand la choisir |
|---|---|
| Dossier (HTML5) | Site web, clé USB, dossier partagé |
| SCORM 1.2 | Plateforme de formation, premier choix pour Moodle |
| SCORM 2004 | Plateforme qui demande cette norme |
| cmi5, xAPI | Plateforme reliée à une base de suivi (LRS) |
| AICC | Plateforme ancienne, sans SCORM |

Pour une plateforme, déposez le fichier ZIP tel quel. **Essayer dans la plateforme simulée** montre ce que le module transmet en SCORM.

### Déposer le module sur Moodle

1. Publiez en **SCORM 1.2**.
2. Dans votre cours Moodle, activez le mode édition et ajoutez une activité **Paquetage SCORM**.
3. Déposez le fichier ZIP et enregistrez.
4. Ouvrez l'activité avec un compte d'étudiant pour vérifier la note.

### Alléger le module

**Poids des images** réduit les images trop grandes. Les originaux restent intacts dans votre projet. Au réglage **Léger**, relisez les captures d'écran : le texte fin peut devenir difficile à lire.

### Mettre en ligne

1. Dans **Mettre en ligne**, cliquez sur **Ajouter un serveur**.
2. Recopiez les informations données par votre hébergeur. Préférez SFTP ou FTPS : en FTP simple, le mot de passe circule en clair.
3. Cliquez sur **Essayer la connexion**. En SFTP, Omegia affiche l'empreinte du serveur la première fois : comparez-la à celle de votre hébergeur.
4. Publiez, puis cliquez sur **Déposer le module**.

Le mot de passe est rangé dans le coffre de Windows. **Préparer un e-mail** ouvre votre messagerie avec un message contenant l'adresse du module.

### Créer un exécutable Windows

Après une publication en **Dossier (HTML5)**, **Créer un exécutable Windows** réunit le module dans un seul fichier. Il s'ouvre d'un double-clic, sans connexion. Il n'est pas signé : Windows peut demander une confirmation, et beaucoup de messageries refusent ce type de fichier. Pour un envoi par e-mail, préférez le ZIP ou un lien.

### Protéger le module

Un **mot de passe** chiffre tout le contenu. Personne ne peut le retrouver : notez-le. Les dates d'ouverture et la liste des sites autorisés freinent les accès, sans les empêcher tout à fait.

### Cours en plusieurs langues

1. **Traduire** exporte tous les textes dans un fichier XLIFF, lu par les logiciels de traduction.
2. Avec le fichier traduit, Omegia crée une copie du cours dans l'autre langue.
3. Dans **Publier**, cochez les langues à réunir. L'apprenant choisit la sienne au départ.

Les voix enregistrées et les textes dessinés dans les images restent à refaire.

### Cours en vidéo

![Les réglages du cours en vidéo](images/cours-en-video.png)

Tout le cours est enregistré dans un fichier MP4, voix et animations comprises. Les quiz et les activités y sont montrés dans leur état de départ. La fenêtre liste ce qui ne sera plus interactif.

Une fois la vidéo créée, **Mettre sur YouTube** ouvre la page d'envoi dans votre navigateur et montre le fichier dans son dossier. L'envoi se fait avec votre compte, sans passer par Omegia.

## Se faire aider par une IA

L'assistant est facultatif et rien n'est branché au départ. Dans **Moteur d'IA**, choisissez entre un modèle installé chez vous et un service en ligne avec votre propre clé. Chaque page indique ce qui sera envoyé et à qui, avant votre clic.

L'assistant peut proposer un plan de cours, des questions, une traduction, une description d'image ou une illustration. Relisez tout : une IA peut se tromper avec assurance. N'envoyez pas de données personnelles à un service en ligne sans en avoir le droit.

## Sauvegarder et partager

- **Historique des versions** garde des étapes de votre projet. Restaurez une version dans une copie pour comparer.
- **Exporter une archive** réunit la présentation et son dossier dans un fichier. Votre collègue l'ouvre avec **Importer une archive**.
- **Préférences** règle la langue, la fréquence de sauvegarde et le dossier de publication. Omegia n'envoie aucune statistique.

## Dans le module

![Le lecteur vu par l'apprenant](images/lecteur.png)

| Touche | Action |
|---|---|
| Flèche droite, Page suivante | Étape ou diapositive suivante |
| Flèche gauche, Page précédente | Étape ou diapositive précédente |
| Maj + flèche | Diapositive suivante ou précédente, sans passer par les étapes |
| K, ou Maj + Espace | Lecture ou pause |
| R | Rejouer la diapositive |
| J et L | Reculer, avancer |
| Flèches haut et bas | Volume |
| P | Plan |
| N | Notes |
| Début, Fin | Première, dernière diapositive |

Les raccourcis à une seule lettre peuvent être désactivés dans les **Réglages du module**.

## En cas de problème

### L'onglet Omegia n'apparaît pas

Fermez toutes les fenêtres PowerPoint, puis rouvrez-le. Si l'onglet manque encore, allez dans **Fichier > Options > Compléments**, choisissez **Compléments COM** en bas, cliquez sur **Atteindre** et cochez Omegia. En dernier recours, relancez l'installateur.

### L'aperçu montre une ancienne version

Enregistrez la présentation, puis actualisez l'aperçu.

### Une diapositive n'est pas identique

Ouvrez **Fidélité** : l'objet concerné y figure avec sa diapositive. Une animation peu courante peut souvent être remplacée par un effet simple.

### Mes quiz ont disparu

Le dossier `.loriot` n'est plus à côté de la présentation, ou l'un des deux a changé de nom. Remettez-les ensemble. Si la présentation a été copiée, Omegia propose de retrouver le projet.

### Le module ne transmet pas la note

Vérifiez que le quiz est de nature **Quiz noté**, que la destination est SCORM et que vous l'ouvrez avec un compte d'étudiant. **Essayer dans la plateforme simulée** montre si le problème vient du module ou de la plateforme.

### Le micro ou la caméra ne répond pas

Dans les paramètres de Windows, ouvrez **Confidentialité et sécurité**, puis autorisez les applications de bureau à utiliser le micro et la caméra. Fermez les logiciels qui s'en servent déjà.

### Mettre Omegia à jour

Ouvrez **Aide > Mises à jour**. Omegia ne cherche une nouvelle version que si vous cliquez sur **Rechercher une mise à jour**. L'installateur téléchargé est accepté seulement s'il porte la signature d'Omegia. La version précédente reste proposée, si vous voulez revenir en arrière.

### Signaler un problème

Décrivez ce que vous avez fait, avec la version de Windows et de PowerPoint, sur la page du projet : github.com/jinroh31-lgtm/omegia. Le journal d'Omegia aide à comprendre une erreur ; un bouton de la fenêtre **Aide** l'ouvre. Ne joignez pas de présentation confidentielle.

## Nouveautés

### Version 1.4.2

- **Capture** : l'image filmée se voit en direct pendant l'enregistrement, avec les niveaux du son.
- **Fin de la capture** : un fichier tenu un instant par l'antivirus ou la synchronisation ne fait plus échouer l'enregistrement.
- **Plusieurs écrans** : la fenêtre de capture reste toujours entière à l'écran, même quand les écrans n'ont pas la même échelle.
- **Secours** : si la fenêtre ne répond plus à l'arrêt, elle se rouvre avec la prise.

### Version 1.4.1

- **Capture** : le message sous « Son de l'ordinateur » nomme la case à activer dans la fenêtre de Windows, « Partager l'audio système ».

### Version 1.4

- **Montage** : nouvelle fenêtre à plusieurs pistes, avec bibliothèque, réglages, glisser-déposer, transitions, fondus, volume, images clés, vitesse, arrêt sur image, incrustation, coupe des silences et musique qui baisse sous la voix.
- **Capture** : le son de l'ordinateur se choisit sous le micro et garde sa propre piste.
- **Habillage** : sommaire sur n'importe quel côté, avec ou sans miniatures ; onze thèmes, neuf dispositions, fond, cadre, barre de commandes, liens, écrans de début et de fin.

### Version 1.3

- **Capture** : le son ne se coupe plus quand l'ordinateur est chargé, et une voix enregistrée trop bas est remontée.
- **Lecture au montage** : image et son restent calés, sans à-coups, y compris au passage des coupes.
- **Montage** : barre de lecture, avance image par image, zoom de la frise jusqu'à l'image, vignettes, zoom de l'image et découpe au clavier.
- **Micro, caméra, haut-parleurs** : chaque appareil est expliqué, avec un essai de quatre secondes.
- **Onglet Omegia** : nouvelles icônes en couleur.

### Version 1.2

- Parcours : le cours dessiné sous forme de schéma, avec des diapositives à déplacer et à relier, des choix, des conditions, des messages, un tirage au sort et plusieurs fins.
- Essai du parcours à côté du schéma, avec le chemin suivi mis en évidence.
- Les règles « l'apprenant demande la suite » s'appliquent aussi quand il clique sur la diapositive ou utilise un raccourci clavier.

### Version 1.1

- Graphiques 3D dessinés en volume et animés : histogrammes, barres, cylindres, cônes, pyramides, courbes, aires et secteurs.
- Aperçu image par image et au ralenti.
- Export des quiz et des activités en H5P.
- Mises à jour signées, à la demande.
- Suivi xAPI, SCORM 2004 et AICC corrigé après des essais sur de vraies plateformes.

### Version 1.0

- Relecture sans serveur, ressources libres, exécutable Windows, page à faire défiler, guide et cours en anglais.
