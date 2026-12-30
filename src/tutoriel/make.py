"""Cours d'accueil d'Omegia : présentation PowerPoint, projet et contenus. Le module est ensuite publié par omegia-publish (tutoriel/construire.sh)."""
import json, os, re, shutil, sys
from pptx import Presentation
from pptx.util import Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.oxml import parse_xml
here = os.path.dirname(os.path.abspath(__file__)); src = os.path.dirname(here); EN = 'en' in sys.argv[1:]; aide = os.path.join(src, 'aide', 'images', *(['en'] if EN else [])); out = os.path.join(here, 'sortie', 'en' if EN else 'fr')
TR = json.load(open(os.path.join(here, 'en.json'), encoding='utf8')); missing = set()
def T(s):
    """Texte dans la langue du cours ; un texte oublié arrête la construction."""
    if not EN or not re.search('[A-Za-zÀ-ÿ]', s): return s
    if s not in TR: missing.add(s)
    return TR.get(s, s)

shutil.rmtree(out, ignore_errors=True); [os.makedirs(os.path.join(out, d)) for d in ('media', 'contents')]
P = 12700; DARK, TEAL, GOLD, PALE, INK, GREY, WHITE = '0B3B3A', '0B5C58', 'F2BF4E', 'E4EFED', '172428', '4A5C60', 'FFFFFF'
prs = Presentation(); prs.slide_width, prs.slide_height = 1280 * P * 3 // 4, 720 * P * 3 // 4; blank = prs.slide_layouts[5]
px = lambda v: Emu(int(v * P * 0.75)); rgb = RGBColor.from_string
for L in prs.slide_layouts: pass

def slide(title, x=64, y=44, w=1150, size=30, color=INK, back='F7FAF9', h=64):
    s = prs.slides.add_slide(blank); s.background.fill.solid(); s.background.fill.fore_color.rgb = rgb(back); t = s.shapes.title; t.left, t.top, t.width, t.height = px(x), px(y), px(w), px(h); put(t.text_frame, [title], size, color, True, anchor=MSO_ANCHOR.TOP); return s
def put(f, lines, size=16, color=INK, bold=False, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, gap=6, inset=0):
    f.word_wrap = True; f.vertical_anchor = anchor; f.margin_left = f.margin_right = px(inset); f.margin_top = f.margin_bottom = px(inset / 2)
    for i, l in enumerate(map(T, lines)):
        p = f.paragraphs[0] if i == 0 else f.add_paragraph(); p.alignment = align; p.space_after = Pt(gap if i < len(lines) - 1 else 0)
        for k, part in enumerate(l.split('**')):
            if not part: continue
            r = p.add_run(); r.text = part; r.font.size = Pt(size); r.font.name = 'Inter'; r.font.bold = bold or k % 2 == 1; r.font.color.rgb = rgb(color)
def text(s, x, y, w, h, lines, **o): b = s.shapes.add_textbox(px(x), px(y), px(w), px(h)); put(b.text_frame, lines if isinstance(lines, list) else [lines], **o); return b
def box(s, x, y, w, h, fill=WHITE, line=None, kind=MSO_SHAPE.ROUNDED_RECTANGLE, r=.06):
    b = s.shapes.add_shape(kind, px(x), px(y), px(w), px(h)); b.shadow.inherit = False
    if kind == MSO_SHAPE.ROUNDED_RECTANGLE: b.adjustments[0] = r
    b.fill.solid(); b.fill.fore_color.rgb = rgb(fill)
    if line: b.line.color.rgb = rgb(line); b.line.width = Pt(1)
    else: b.line.fill.background()
    deco(b); return b
def deco(sh, alt=None):
    c = sh._element.xpath('.//p:cNvPr')[0]
    if alt: c.set('descr', T(alt)); return
    c.append(parse_xml('<a:extLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst>'))
def pic(s, file, x, y, w, alt, frame=True):
    p = s.shapes.add_picture(file, px(x), px(y), width=px(w)); deco(p, alt)
    if frame: p.line.color.rgb = rgb('CBD8D7'); p.line.width = Pt(1)
    return p
def reveal(s, steps):
    """Une étape au clic par liste d'objets : fondu d'ouverture."""
    n = [2]; nid = lambda: (n.__setitem__(0, n[0] + 1), n[0])[1]; pars = ''
    for group in steps:
        inner = ''
        for i, sh in enumerate(group):
            a, b, c = nid(), nid(), nid()
            inner += f'<p:par><p:cTn id="{a}" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="{"clickEffect" if i == 0 else "withEffect"}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="{b}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="{sh.shape_id}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set><p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="{c}" dur="500"/><p:tgtEl><p:spTgt spid="{sh.shape_id}"/></p:tgtEl></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par>'
        pars += f'<p:par><p:cTn id="{nid()}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="{nid()}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>{inner}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>'
    s._element.append(parse_xml(f'<p:timing xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>{pars}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>'))
content = {}   # diapositive (rang) → réglages
def attach(prop, idc, gate='none'): content[len(prs.slides) - 1] = {'content': {prop: idc, 'gate': gate, **({'onPass': {'kind': 'next'}, 'onFail': {'kind': 'next'}} if prop == 'quiz' else {})}}
def activity(idc, title, model, items, intro='', **o):
    a = {'format': 'omegia.activity', 'version': 1, 'id': idc, 'title': T(title), 'lang': 'en' if EN else 'fr', 'model': model, 'showTitle': True, 'intro': T(intro), 'nav': 'free', 'numbering': 'num', 'items': [{'id': f'e{i}', 'text': '', **{k: T(v) if k in ('title', 'text') else {**v, 'alt': T(v['alt'])} if k == 'media' else v for k, v in x.items()}} for i, x in enumerate(items)], **o}
    json.dump(a, open(os.path.join(out, 'contents', idc + '.activity.json'), 'w'), ensure_ascii=False, indent=1); slide(title); attach('activity', idc)
def media(name): shutil.copy(os.path.join(aide, name), os.path.join(out, 'media', name)); return 'media/' + name
rib = json.load(open(os.path.join(aide, 'ruban-replie.json')))['at']; RIB = 'L\'onglet Omegia : groupes Démarrer, Navigation, Voix, Activités, Vérifier, Diffuser et IA'

# 1. Bienvenue
s = slide('Bienvenue dans Omegia', x=84, y=230, w=760, size=44, color=WHITE, back=DARK, h=80); box(s, 84, 200, 72, 6, GOLD, kind=MSO_SHAPE.RECTANGLE)
text(s, 84, 322, 700, 120, ['Ce cours vous apprend à transformer une présentation PowerPoint en module e-learning. Il dure dix minutes environ.'], size=18, color='DCE9E7')
text(s, 84, 440, 700, 80, ['Il a été fait avec Omegia. Avancez avec les flèches du clavier ou le bouton **Suivant**, en bas.'], size=14, color='DCE9E7')
pic(s, os.path.join(src, '../design/logo/tutoriel.png'), 900, 210, 280, 'Logo d\'Omegia', frame=False)

# 2. Le principe
s = slide('Quatre étapes, toujours les mêmes'); steps = []
for i, (t, d) in enumerate([('Préparer', 'Vous écrivez vos diapositives dans PowerPoint, avec vos animations habituelles.'), ('Enrichir', 'Vous ajoutez voix, quiz, activités, vidéos ou documents depuis l\'onglet Omegia.'), ('Vérifier', 'L\'aperçu montre le module comme le verra l\'apprenant. Omegia signale les oublis.'), ('Publier', 'Vous obtenez un dossier pour un site web, ou un paquet pour votre plateforme.')]):
    x = 64 + i * 294; b = box(s, x, 170, 270, 330, WHITE, 'CBD8D7'); c = box(s, x + 24, 196, 56, 56, TEAL if i < 3 else GOLD, kind=MSO_SHAPE.OVAL); n = text(s, x + 24, 196, 56, 56, str(i + 1), size=20, bold=True, color=WHITE if i < 3 else INK, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
    t1 = text(s, x + 24, 272, 224, 40, t, size=20, bold=True); t2 = text(s, x + 24, 318, 224, 170, d, size=14, color=GREY); steps.append([b, c, n, t1, t2])
reveal(s, steps[1:]); text(s, 64, 560, 1100, 60, 'Vous pouvez revenir à une étape à tout moment : rien n\'est figé, et vos diapositives restent un fichier PowerPoint normal.', size=16)

# 3. L'onglet
P7 = [('grpStart', 'Démarrer', 'Accueil pour créer ou reprendre un travail. **Projet** exporte une archive et garde l\'historique. **Aide** ouvre le guide complet.'), ('grpNavigation', 'Navigation', 'Ce qui règle le parcours : titres, durées, diapositives masquées, règles, intervenants, documents et glossaire.'), ('grpVoice', 'Voix', 'Enregistrer sa voix, utiliser une voix de Windows, ajouter des sous-titres.'), ('grpActivities', 'Activités', 'Quiz, dialogue, activité, livre, capture vidéo, page web. Chacun occupe une diapositive.'), ('grpVerify', 'Vérifier', 'L\'aperçu, le rapport de fidélité et les contrôles. L\'habillage change les couleurs et le logo du lecteur.'), ('grpPublish', 'Diffuser', 'Publier le module, en faire une vidéo ou le traduire.'), ('grpAi', 'IA', 'Une aide facultative. Rien n\'est branché tant que vous n\'avez pas choisi un moteur.')]
media('ruban-replie.png')
activity('onglet', 'L\'onglet Omegia dans PowerPoint', 'tabs', [{'title': t, 'text': d, 'media': {'kind': 'image', 'ref': media(f'groupe-{g[3:].lower()}.png'), 'alt': f'Groupe {t} de l\'onglet Omegia'}} for g, t, d in P7], intro='Ouvrez les sept onglets pour découvrir chaque groupe de commandes.')

# 4. Les fichiers
s = slide('Où est rangé votre travail'); f1 = box(s, 64, 150, 540, 130, WHITE, 'CBD8D7'); a1 = text(s, 88, 170, 490, 100, ['**Ma formation.pptx**', 'Vos diapositives, vos animations, vos notes.'], size=16)
f2 = box(s, 64, 300, 540, 130, WHITE, 'CBD8D7'); a2 = text(s, 88, 320, 490, 100, ['**Ma formation.loriot** (dossier)', 'Quiz, voix, activités, réglages, historique.'], size=16); f3 = box(s, 64, 450, 540, 130, WHITE, 'CBD8D7'); a3 = text(s, 88, 470, 490, 100, ['**Ma formation - module** (dossier)', 'Le résultat publié, à refaire autant de fois que vous voulez.'], size=16)
k = box(s, 660, 150, 556, 430, PALE); t = text(s, 696, 184, 484, 380, ['**À retenir**', 'Gardez la présentation et son dossier au même endroit.', 'Pour déplacer ou envoyer un cours à un collègue, utilisez **Projet > Exporter une archive** : tout part dans un seul fichier.', 'Enregistrez la présentation avant de lancer un aperçu : Omegia lit le fichier enregistré.'], size=17, gap=14); reveal(s, [[f2, a2], [f3, a3], [k, t]])

# 5. Régler
s = slide('Régler les diapositives'); text(s, 64, 130, 470, 420, ['**Réglages des diapositives** ouvre un tableau de tout le cours. Vous pouvez y changer :', '•  le titre affiché dans le plan ;', '•  le passage à la suite : au clic, automatique, ou les deux ;', '•  les diapositives à masquer ;', '•  la destination du bouton Suivant ;', '•  le verrouillage : l\'apprenant doit attendre la fin.', 'Sélectionnez plusieurs lignes pour les régler ensemble.'], size=16, gap=10)
pic(s, os.path.join(aide, 'reglages.png'), 570, 130, 646, 'Fenêtre Réglages des diapositives : un tableau avec le titre, la durée et l\'avancement de chaque diapositive')
text(s, 570, 456, 646, 60, '**Réglages du module** choisit la navigation libre ou imposée, la reprise et les conditions de réussite.', size=14, color=GREY)

# 6. Enrichir
activity('contenus', 'Quel contenu pour quel besoin ?', 'cards', [{'title': t, 'text': d} for t, d in [('Vérifier ce qui est retenu', '**Quiz** : treize types de questions, un barème, un seuil de réussite. La note part vers la plateforme.'), ('Faire découvrir', '**Activité** : page à faire défiler, volets, onglets, frise, image commentée, galerie… et trois formats de jeu : tri, questions à points, simulation.'), ('Mettre en situation', '**Dialogue** : un personnage parle, l\'apprenant choisit sa réponse, l\'échange change selon ses choix.'), ('Donner un document à lire', '**Livre** : un PDF ou un document Word devient un livre à feuilleter, avec recherche.'), ('Montrer un logiciel', '**Capture vidéo** : l\'écran, la caméra ou les deux, puis un montage à plusieurs pistes.'), ('Reprendre une page existante', '**Page web** : une adresse, un fichier HTML ou le code d\'une vidéo en ligne.')]], intro='Retournez les cartes : à chaque besoin son outil.')

# 7. Simulation
Z = lambda c: {k: rib[c][k] for k in 'xywh'}; shot = {'kind': 'image', 'ref': 'media/ruban-replie.png', 'alt': RIB}
activity('essai', 'À vous de jouer', 'simulation', [{'title': t, 'text': h, 'media': shot, 'zone': Z(c)} for t, h, c in [('Vous voulez ajouter trois questions après la diapositive 4. Sur quelle commande cliquez-vous ?', 'Cherchez dans le groupe Activités.', 'cmdQuiz'), ('Vous voulez entendre et voir le résultat avant de publier. Où cliquez-vous ?', 'Le groupe Vérifier commence par cette commande.', 'cmdPreview'), ('Une image n\'a pas de description. Quelle commande permet d\'en ajouter une ?', 'Elle est au milieu du groupe Vérifier.', 'cmdAltText'), ('Le cours est prêt. Quelle commande crée le module ?', 'Regardez le groupe Diffuser.', 'cmdPublish')]], intro='Cliquez au bon endroit dans l\'onglet.')

# 8. Voix
activity('voix', 'Donner de la voix', 'steps', [{'title': t, 'text': d} for t, d in [('Écrire le texte', 'Écrivez ce que vous direz dans les **notes** de chaque diapositive. Omegia les reprend comme script.'), ('Créer la voix', 'Deux façons : **Enregistrer la voix** avec votre micro, ou **Voix de synthèse** avec une voix de Windows, sur votre ordinateur.'), ('Caler les animations', 'Pendant l\'enregistrement, appuyez sur **Espace** pour faire apparaître l\'étape suivante. Le moment est retenu.'), ('Corriger', 'Dans **Narration**, coupez une hésitation, réduisez le bruit ou refaites une seule diapositive.'), ('Ajouter les sous-titres', 'Omegia les crée à partir du script. Relisez-les : beaucoup de personnes suivent un cours sans le son.')]], intro='Une narration se fait en cinq temps.')

# 9. Vérifier
s = slide('Vérifier avant de publier'); st = []
for i, (t, d) in enumerate([('Aperçu', 'Le module tel qu\'il sera, sur ordinateur, tablette ou téléphone.'), ('Fidélité', 'Les effets de PowerPoint qui ne sont pas repris à l\'identique, avec la diapositive concernée.'), ('Contrôler', 'Les oublis : lien cassé, question sans bonne réponse, image sans description.'), ('Descriptions et Ordre de lecture', 'Ce qu\'entend une personne qui utilise un lecteur d\'écran.')]):
    y = 140 + i * 112; b = box(s, 64, y, 600, 96, WHITE, 'CBD8D7', r=.12); a = box(s, 64, y, 8, 96, TEAL, kind=MSO_SHAPE.RECTANGLE); x = text(s, 96, y + 14, 550, 76, ['**' + t + '**', d], size=15, gap=3); st.append([b, a, x])
reveal(s, st[1:]); pic(s, os.path.join(aide, 'ordre-de-lecture.png'), 700, 140, 516, 'Fenêtre Ordre de lecture : les objets de la diapositive portent un numéro')
text(s, 700, 462, 516, 100, 'Prenez une minute pour suivre votre module au clavier seul : c\'est le contrôle le plus utile.', size=16)

# 10. Publier
activity('publier', 'Publier : que choisir ?', 'accordion', [{'title': t, 'text': d} for t, d in [('Pour un site web ou une clé USB', 'Choisissez **Dossier (HTML5)**. Le module s\'ouvre avec le fichier `index.html`, même sans connexion.'.replace('`', '')), ('Pour une plateforme de formation', 'Choisissez **SCORM 1.2** : presque toutes les plateformes le lisent, Moodle compris. Déposez le fichier ZIP dans la plateforme.\nLes autres formats (SCORM 2004, cmi5, xAPI, AICC) servent quand votre plateforme les demande.'), ('Pour le mettre en ligne', 'Dans la même fenêtre, **Mettre en ligne** envoie le module sur votre serveur en SFTP, FTPS ou FTP.'), ('Pour le regarder sans interaction', '**Cours en vidéo** enregistre tout le cours dans un fichier MP4. Les quiz y deviennent des images.'), ('Pour en limiter l\'accès', 'Un **mot de passe** chiffre tout le contenu. Notez-le : personne ne peut le retrouver.')]])

# 11. Quiz
Q = []
def q(prompt, ok, ko, *choices): Q.append({'id': f'q{len(Q)}', 'type': 'single', 'prompt': T(prompt), 'points': 10, 'choices': [{'id': 'abcd'[i], 'text': T(c), 'correct': i == ok} for i, c in enumerate(choices)], 'feedback': {'mode': 'result', 'correct': T('Exact.'), 'incorrect': T(ko)}})
q('Où écrivez-vous vos diapositives ?', 1, 'Les diapositives se font dans PowerPoint ; Omegia s\'y ajoute.', 'Dans la fenêtre Accueil d\'Omegia', 'Dans PowerPoint, comme d\'habitude', 'Dans un navigateur')
q('Vous envoyez un cours à une collègue qui doit le modifier. Que lui donnez-vous ?', 2, 'L\'archive contient la présentation et son dossier : rien ne manque.', 'Le dossier publié', 'Le fichier PowerPoint seul', 'Une archive du projet')
q('Votre plateforme est un Moodle. Quel format choisir en premier ?', 0, 'SCORM 1.2 est lu directement par Moodle.', 'SCORM 1.2', 'Dossier (HTML5)', 'Cours en vidéo')
q('Vous avez modifié une diapositive et l\'aperçu montre l\'ancienne. Que faire ?', 1, 'Omegia lit le fichier enregistré.', 'Redémarrer Windows', 'Enregistrer la présentation, puis actualiser l\'aperçu', 'Publier une première fois')
json.dump({'format': 'omegia.quiz', 'version': 1, 'id': 'bilan', 'title': T('Vérifiez ce que vous avez retenu'), 'lang': 'en' if EN else 'fr', 'kind': 'graded', 'intro': {'show': False, 'title': '', 'text': ''}, 'settings': {'submit': 'each', 'passing': {'kind': 'percent', 'value': 75}, 'attempts': 1, 'attemptReduction': 0, 'penalty': 0, 'noAnswerPenalty': 0, 'points': 10, 'shuffleQuestions': False, 'shuffleAnswers': True, 'allowNegative': False, 'reveal': True, 'showList': False, 'showPoints': False, 'allowSkip': False, 'retakes': -1, 'showCorrect': True, 'allowPrint': False, 'end': {'kind': 'continue'}, 'pass': {'show': 'full'}, 'fail': {'show': 'full'}}, 'groups': [{'id': 'g1', 'title': 'Bilan', 'mode': 'all', 'questions': Q}]}, open(os.path.join(out, 'contents', 'bilan.quiz.json'), 'w'), ensure_ascii=False, indent=1)
slide('Vérifiez ce que vous avez retenu'); attach('quiz', 'bilan')

# 12. Suite
s = slide('Votre premier module, maintenant', color=WHITE, back=DARK); y = 150
for i, l in enumerate(['Ouvrez une présentation courte, déjà enregistrée : cinq diapositives suffisent.', 'Onglet **Omegia**, puis **Aperçu**. Regardez le résultat.', 'Ajoutez un **Quiz** de deux questions à la fin.', 'Cliquez sur **Publier**, choisissez **Dossier (HTML5)**, puis **Lancer le module**.']):
    box(s, 64, y + i * 84, 52, 52, GOLD, kind=MSO_SHAPE.OVAL); text(s, 64, y + i * 84, 52, 52, str(i + 1), size=18, bold=True, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE); text(s, 140, y + i * 84, 1040, 52, l, size=19, color=WHITE, anchor=MSO_ANCHOR.MIDDLE)
text(s, 64, 520, 1120, 90, ['Le guide complet est dans **Aide**, dans l\'onglet Omegia. Ce cours se rouvre depuis la même fenêtre.'], size=16, color='DCE9E7')

deck = os.path.join(out, 'accueil.pptx'); prs.core_properties.author = 'Omegia'; prs.core_properties.title = T('Premiers pas avec Omegia'); prs.save(deck)
keys = [f's{x.get("id")}' for x in prs.slides._sldIdLst]
json.dump({'format': 'loriot.project', 'schemaVersion': '1.0.0', 'projectId': '0e6a1c00-0000-4000-8000-00000000000' + ('2' if EN else '1'), 'presentation': {'relativePath': 'accueil.pptx', 'fingerprint': '', 'slideIdsKnown': []},
 'course': {'title': T('Premiers pas avec Omegia'), 'lang': 'en' if EN else 'fr', 'navigation': 'free', 'resume': 'auto', 'stateOnReturn': 'final', 'autoStart': True, 'thumbs': True, 'speed': False, 'look': {'version': 1, 'base': 'atelier', 'layout': 'simple'},
 'glossary': [{'term': T(t), 'text': T(d)} for t, d in [('Module', 'Ce que vous publiez : un dossier ou un paquet que l\'apprenant ouvre.'), ('SCORM', 'Format lu par les plateformes de formation. Il transmet l\'achèvement et la note.'), ('Script', 'Texte à dire sur une diapositive, pris dans les notes de PowerPoint.'), ('Déclencheur', 'Animation qui part quand on clique sur un objet précis.'), ('Habillage', 'Couleurs, logo et boutons autour des diapositives.')]]},
 'slides': {k: {'advance': {'onClick': True, 'mode': 'click'}, **content.get(i, {})} for i, k in enumerate(keys)}, 'publish': []}, open(os.path.join(out, 'projet.json'), 'w'), ensure_ascii=False, indent=1)
if missing: sys.exit('textes sans traduction :\n' + '\n'.join(sorted(missing)))
print(len(keys), 'diapositives', 'en' if EN else 'fr')
