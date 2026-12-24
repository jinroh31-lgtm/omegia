# Données transmises à la plateforme (F-146, I-25) — SCORM, lot L1

Mise en œuvre : `src/web/packages/lms/src/scorm.ts` (`mapOutcome`) ; table de vérité : `packages/lms/test/lms.test.ts`.

| Situation | SCORM 1.2 `cmi.core.lesson_status` | SCORM 2004 `completion_status` / `success_status` |
|---|---|---|
| Critère d'achèvement non atteint | `incomplete` | `incomplete` / `unknown` |
| Achevé, sans évaluation | `completed` | `completed` / `unknown` |
| Réussi | `passed` (ou `completed`, choix de l'auteur) | selon achèvement / `passed` |
| Échoué | `failed` (ou `incomplete`, choix de l'auteur) | selon achèvement / `failed` |

| Donnée | SCORM 1.2 | SCORM 2004 |
|---|---|---|
| Score | `score.raw/min/max` | `score.raw/min/max/scaled` |
| Temps de session | `session_time` HHHH:MM:SS.ss | `session_time` ISO 8601 |
| Emplacement | `lesson_location` = clé de diapositive | `location` |
| Reprise | `suspend_data`, 4 096 caractères au plus | `suspend_data`, 64 000 au plus |
| Sortie | `exit` = `suspend` ou vide | `exit` = `suspend` ou `normal` |
| Progression | — | `progress_measure` = 1 à l'achèvement seulement |

Un statut déjà enregistré n'est jamais dégradé à la réouverture. En L1, aucun contenu n'est évalué : réussite et score ne sont donc pas transmis (quiz : L3).
