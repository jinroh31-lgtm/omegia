// Libellés de la coquille (I-33 : français et anglais, rédigés pour l'outil). La publication peut les surcharger.
export const LABELS: Record<'fr' | 'en', Record<string, string>> = {
  fr: {
    'player.region': 'Lecteur du module', 'controls': 'Commandes de lecture',
    'prev': 'Précédent', 'next': 'Suivant', 'play': 'Lecture', 'pause': 'Pause', 'replay': 'Rejouer la diapositive',
    'outline': 'Plan', 'outline.close': 'Fermer le plan', 'outline.sum': '{n} sur {total} · {p} %', 'links': 'Liens', 'cover.count': 'Diapositives : {n}', 'end.title': 'Vous avez terminé', 'outline.search': 'Rechercher dans le plan', 'outline.noResult': 'Aucun résultat pour « {q} ».',
    'outline.results': '{n} résultat(s)', 'outline.seen': 'vue', 'outline.current': 'diapositive en cours', 'outline.unavailable': 'pas encore accessible',
    'fullscreen': 'Plein écran', 'counter': '{n} / {total}', 'counter.hidden': 'Annexe',
    'progress.course': '{n} vues sur {total}', 'progress.slide': 'Progression de la diapositive', 'progress.step': 'étape {k} sur {n}',
    'slide.announce': 'Diapositive {n} sur {total} : {title}', 'slide.annexAnnounce': 'Annexe : {title}',
    'refuse.locked': 'Navigation verrouillée : terminez cette diapositive pour continuer.',
    'refuse.lockedIn': 'Navigation verrouillée : disponible dans {t}.',
    'refuse.quiz': 'Terminez le quiz de cette partie pour accéder à la suite.',
    'refuse.notSeen': "Cette diapositive n'est pas encore accessible : la navigation est limitée aux diapositives vues.",
    'refuse.currentNotSeen': 'Terminez cette diapositive pour avancer (navigation en avant seulement).',
    'refuse.disabled': "Cette commande n'est pas disponible sur cette diapositive.",
    'refuse.outOfRange': 'Vous êtes à la fin du module.',
    'locked.badge': 'Suite dans {t}', 'note.close': 'Fermer le message', 'logic.yes': 'oui', 'logic.no': 'non',
    'path.step': 'Étape {n}', 'path.done': 'Parcours terminé', 'path.progress': 'Étape {n}, encore {k} au moins', 'path.last': 'Étape {n}', 'path.continue': 'Continuer', 'path.back': 'Revoir la diapositive', 'path.end': 'Fin du parcours', 'path.again': 'Recommencer', 'path.close': 'Terminer', 'path.choose': 'Votre choix',
    'start': 'Commencer', 'start.title': 'Prêt à commencer ?',
    'resume.title': 'Reprendre où vous en étiez ?', 'resume.body': 'Vous vous étiez arrêté à la diapositive {n} : {title}.',
    'resume.yes': 'Reprendre', 'resume.no': 'Recommencer depuis le début',
    'end': 'Fin du module. Vous pouvez fermer cette fenêtre.', 'loading': 'Chargement du module…',
    'lms.lost': 'La plateforme de formation ne répond plus. Votre progression est gardée sur cet appareil et sera transmise à la prochaine ouverture.',
    'language': 'Langue : {l}. Changer de langue', 'speed': 'Vitesse de lecture', 'mute': 'Couper le son', 'unmute': 'Rétablir le son', 'captions': 'Sous-titres', 'camera': 'Vidéo de l’intervenant', 'camera.size': 'Largeur de la vidéo de l’intervenant', 'camera.toggle': 'Afficher l’intervenant', 'music': 'Fond sonore', 'progress.time': '{t} sur {d}',
    'media.play': 'Lire le média', 'link.external': '(nouvelle fenêtre)', 'review': 'Remarques', 'review.slide': 'Remarques, diapositive {n}', 'review.name': 'Votre nom', 'review.text': 'Votre remarque sur cette diapositive', 'review.add': 'Ajouter', 'review.export': 'Enregistrer le fichier de remarques', 'review.exported': 'Fichier enregistré dans vos téléchargements : renvoyez-le à l’auteur.', 'review.count': 'Remarques sur tout le module : {n}', 'review.del': 'Supprimer : {t}', 'review.file': 'Remarques', 'review.anon': 'sans nom', 'review.noStore': 'Ce navigateur ne garde rien : enregistrez le fichier avant de fermer.', 'docs': 'Documents', 'docs.both': 'Documents et glossaire', 'glossary': 'Glossaire', 'glossary.search': 'Rechercher dans le glossaire', 'docs.close': 'Fermer ce panneau', 'notes': 'Notes', 'notes.close': 'Fermer les notes', 'notes.none': 'Pas de notes pour cette diapositive.', 'speaker': 'Intervenant : {n}', 'speaker.open': 'Intervenant : {n}. Voir la fiche', 'speaker.close': 'Fermer la fiche',
    'web.disk': 'La vidéo « {t} » ne peut pas être lue depuis un fichier ouvert sur l’ordinateur. Elle le sera une fois le module en ligne.', 'web.silent': 'La vidéo ne s’affiche pas ? Elle a pu être supprimée, ou être bloquée par votre réseau.',
    'web.open': 'Ouvrir dans une nouvelle fenêtre', 'web.frame': 'Contenu web', 'web.offline': '« {t} » demande une connexion à internet. Le contenu s’affichera dès qu’elle sera rétablie.', 'web.http': '« {t} » ne peut pas s’afficher ici : son adresse n’est pas sécurisée (http).',
  },
  en: {
    'player.region': 'Module player', 'controls': 'Playback controls',
    'prev': 'Previous', 'next': 'Next', 'play': 'Play', 'pause': 'Pause', 'replay': 'Replay slide',
    'outline': 'Outline', 'outline.close': 'Close outline', 'outline.sum': '{n} of {total} · {p}%', 'links': 'Links', 'cover.count': 'Slides: {n}', 'end.title': 'You have finished', 'outline.search': 'Search the outline', 'outline.noResult': 'No result for “{q}”.',
    'outline.results': '{n} result(s)', 'outline.seen': 'viewed', 'outline.current': 'current slide', 'outline.unavailable': 'not available yet',
    'fullscreen': 'Full screen', 'counter': '{n} / {total}', 'counter.hidden': 'Appendix',
    'progress.course': '{n} viewed of {total}', 'progress.slide': 'Slide progress', 'progress.step': 'step {k} of {n}',
    'slide.announce': 'Slide {n} of {total}: {title}', 'slide.annexAnnounce': 'Appendix: {title}',
    'refuse.quiz': 'Finish the quiz in this section to continue.',
    'refuse.locked': 'Navigation locked: finish this slide to continue.',
    'refuse.lockedIn': 'Navigation locked: available in {t}.',
    'refuse.notSeen': 'This slide is not available yet: navigation is limited to viewed slides.',
    'refuse.currentNotSeen': 'Finish this slide to move on (forward-only navigation).',
    'refuse.disabled': 'This command is not available on this slide.',
    'refuse.outOfRange': 'You have reached the end of the module.',
    'note.close': 'Close the message', 'logic.yes': 'yes', 'logic.no': 'no', 'locked.badge': 'Next in {t}',
    'path.step': 'Step {n}', 'path.done': 'Path completed', 'path.progress': 'Step {n}, at least {k} to go', 'path.last': 'Step {n}', 'path.continue': 'Continue', 'path.back': 'See the slide again', 'path.end': 'End of the path', 'path.again': 'Start again', 'path.close': 'Finish', 'path.choose': 'Your choice',
    'start': 'Start', 'start.title': 'Ready to start?',
    'resume.title': 'Resume where you left off?', 'resume.body': 'You stopped at slide {n}: {title}.',
    'resume.yes': 'Resume', 'resume.no': 'Start over',
    'end': 'End of the module. You can close this window.', 'loading': 'Loading the module…',
    'lms.lost': 'The learning platform is not responding. Your progress is kept on this device and will be sent next time.',
    'language': 'Language: {l}. Change language', 'speed': 'Playback speed', 'mute': 'Mute', 'unmute': 'Unmute', 'captions': 'Captions', 'camera': 'Presenter video', 'camera.size': 'Presenter video width', 'camera.toggle': 'Show the presenter', 'music': 'Background music', 'progress.time': '{t} of {d}',
    'media.play': 'Play media', 'link.external': '(new window)', 'review': 'Remarks', 'review.slide': 'Remarks, slide {n}', 'review.name': 'Your name', 'review.text': 'Your remark on this slide', 'review.add': 'Add', 'review.export': 'Save the remarks file', 'review.exported': 'File saved in your downloads: send it back to the author.', 'review.count': 'Remarks on the whole module: {n}', 'review.del': 'Delete: {t}', 'review.file': 'Remarks', 'review.anon': 'no name', 'review.noStore': 'This browser keeps nothing: save the file before closing.', 'docs': 'Documents', 'docs.both': 'Documents and glossary', 'glossary': 'Glossary', 'glossary.search': 'Search the glossary', 'docs.close': 'Close this panel', 'notes': 'Notes', 'notes.close': 'Close notes', 'notes.none': 'No notes for this slide.', 'speaker': 'Presenter: {n}', 'speaker.open': 'Presenter: {n}. Open the card', 'speaker.close': 'Close the card',
    'web.disk': 'The video “{t}” cannot play from a file opened on the computer. It will once the module is online.', 'web.silent': 'Video not showing? It may have been deleted, or be blocked by your network.',
    'web.open': 'Open in a new window', 'web.frame': 'Web content', 'web.offline': '“{t}” needs an internet connection. It will appear as soon as you are back online.', 'web.http': '“{t}” cannot be shown here: its address is not secure (http).',
  },
};

export function labelsFor(lang: string, overrides: Record<string, string> = {}) {
  const base = LABELS[lang.toLowerCase().startsWith('fr') ? 'fr' : 'en'];
  const all = { ...base, ...overrides };
  return (key: string, args: Record<string, string | number> = {}) =>
    (all[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(args[k] ?? ''));
}

export function formatClock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
