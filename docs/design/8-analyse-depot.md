# Passation : analyse d'un dépôt (#8, prépare #9)

Fichier Figma (brouillons) : <https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO>

Périmètre : saisie de l'URL, analyse en cours, erreurs, résultat partiel et première vue en liste. Le graphe, le zoom, la recherche, les filtres, le détail d'un nœud et le partage sont hors périmètre.

L'issue #8 exclut l'interface d'exploration : cette maquette prépare le front et le critère « saisie, chargement, vide, erreur » de #9.

## Parcours

1. Sur `/`, saisie de l'URL complète, puis « Analyser » (ou Entrée).
2. Format invalide : erreur sous le champ, sans appel à l'API, adresse inchangée.
3. Format valide : navigation vers `/analyse?repo=<owner>/<repo>` (nouvelle entrée d'historique). C'est cette page qui lance l'analyse.
4. Analyse en cours : « Annuler » revient à la saisie, URL conservée.
5. Issue, toujours sur la même adresse :
   - succès : liste des workflows et de leurs dépendances (branche par défaut) ;
   - succès partiel (référence en échec, borne, délai, quota atteint en cours de route) : même liste, avec un avertissement ;
   - erreur : message, URL conservée dans le champ, action de reprise.

## Adresses et navigation

| Adresse | Contenu |
|---|---|
| `/` | Saisie |
| `/analyse?repo=<owner>/<repo>` | En cours, puis résultat ou erreur |

- L'adresse désigne un dépôt, pas un instantané : le contenu peut changer d'une visite à l'autre. Le lien d'instantané relève de #10.
- Ouverture directe et rechargement lancent l'analyse, servie par un cache serveur quand il a le résultat. La date affichée (`generatedAt`) dit de quand date l'analyse. Pas de bouton « forcer une nouvelle analyse » en V1.
- L'analyse est lancée par la page une fois affichée dans le navigateur : ni pendant le rendu serveur, ni au préchargement d'un lien (survol compris), pour qu'un robot ou un aperçu de lien ne consomme pas le débit. Le rendu serveur affiche l'état « en cours » ; sans JavaScript, un `<noscript>` indique qu'il est nécessaire.
- `repo` valide : `owner` en `[A-Za-z0-9-]{1,39}`, `repo` en `[A-Za-z0-9._-]{1,100}` hors `.` et `..`, exactement un `/`. Un suffixe `.git` ou un `/` final est retiré et l'adresse est remplacée (sans nouvelle entrée d'historique). Le `/` s'affiche tel quel ; sa forme encodée `%2F` est acceptée.
- `repo` absent, répété ou invalide : écran « Adresse invalide » ([17](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=6-133)), **aucun appel**, champ vide.
- Retour arrière depuis `/analyse` : retour à `/`, champ prérempli avec la dernière URL envoyée. Pendant le chargement, il vaut « Annuler » : requête abandonnée, réponse tardive ignorée.
- Retour puis avant, dans la même visite : un résultat déjà reçu est réaffiché sans nouvel appel. Une erreur n'est pas relancée automatiquement.
- « Annuler » : va à `/` en remplaçant l'entrée courante, champ prérempli (fonctionne aussi après une ouverture directe).
- « Analyser un autre dépôt » : lien vers `/`, champ vide.
- Sur un écran d'erreur, envoyer la même URL relance l'analyse sur la même adresse ; une autre URL ouvre la nouvelle adresse.
- Aucune relance automatique, quelle que soit l'erreur.

## États de la page de résultat

| État | Déclencheur | Titre du document | Écran |
|---|---|---|---|
| En cours | adresse valide, sans réponse | Analyse de owner/repo | 03, 11 |
| Succès | `200`, ni problème ni troncature | owner/repo | 08, 23 |
| Partiel | `200` avec troncature ou problèmes | owner/repo, résultat partiel | 09, 13, 14, 22 |
| Erreur | réponse d'erreur ou absence de réponse | titre de l'erreur | 04 à 07, 12, 15, 16, 18 à 21 |
| Adresse invalide | `repo` invalide | Adresse invalide | 17 |

## Écrans

Mobile : 360 px. Desktop : 1280 px, contenu centré sur 720 px.

| Écran | Mobile | Desktop |
|---|---|---|
| Saisie | [01](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-64) | [10](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-235) (champ avec focus) |
| Saisie invalide | [02](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-77) | |
| Analyse en cours | [03](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-91) | [11](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-248) |
| Dépôt introuvable | [04](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-107) | |
| Aucun workflow (vide) | [05](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-122) | |
| Quota atteint, rien lu | [06](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-137) | [12](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-264) |
| Erreur inattendue | [07](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-152) | |
| Résultat | [08](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-167) | |
| Résultat partiel | [09](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-195), [14 sombre](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-319) | [13](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-279) |
| Limite de débit | [15](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=6-103) | [16](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=6-118) |
| Adresse de résultat invalide | [17](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=6-133) | |
| Service occupé | [18](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=6-148) | |
| Analyse trop longue | [19](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=6-163) | |
| Erreur GitHub | [20](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=6-178) | |
| Demande refusée | [21](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=6-193) | |
| Partiel, quota atteint en cours | [22](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=6-208) | |
| Image de conteneur et référence inconnue | [23](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=6-253) | |

Les écrans d'erreur sans version desktop suivent la mise en page de 12 et 16.

## Jetons

À reporter dans `frontend/src/styles.css` (`@theme`, puis surcharge sombre via `prefers-color-scheme`).

| Jeton | Clair | Sombre |
|---|---|---|
| `--color-background` | `#ffffff` | `#0b1020` |
| `--color-foreground` | `#111827` | `#f3f4f6` |
| `--color-card` | `#ffffff` | `#121829` |
| `--color-muted` | `#f3f4f6` | `#1b2236` |
| `--color-muted-foreground` | `#4b5563` | `#aab2c5` |
| `--color-border` (décoratif) | `#e5e7eb` | `#2a3248` |
| `--color-input` (bord des contrôles) | `#6b7280` | `#7c859b` |
| `--color-primary` | `#1d4ed8` | `#93b4ff` |
| `--color-primary-hover` | `#1e40af` | `#b4cbff` |
| `--color-primary-foreground` | `#ffffff` | `#0b1020` |
| `--color-ring` | `#1d4ed8` | `#93b4ff` |
| `--color-destructive` | `#b91c1c` | `#fca5a5` |
| `--color-destructive-subtle` | `#fef2f2` | `#3a1518` |
| `--color-warning` | `#92400e` | `#fcd34d` |
| `--color-warning-subtle` | `#fffbeb` | `#33260a` |

Thème : clair ou sombre selon le système, sans bascule.

Rayons : `--radius-md` 8 px (contrôles, lignes), `--radius-lg` 12 px (blocs). Espacements : 8, 12, 16, 24 px (échelle Tailwind par défaut). Typographie : pile sans empattement par défaut de Tailwind (Inter dans Figma) ; titre 24 px mobile et 30 px desktop (36 px à l'accueil), corps 16 px, secondaire 14 px.

Limites du fichier Figma (plan Starter, un seul mode par collection) : le thème sombre est une collection séparée `color-dark`, et l'écran 14 est une copie détachée des composants, à titre d'aperçu. Les espacements des écrans sont des valeurs fixes, non liées aux variables.

## Composants

| Composant Figma | Variantes | Rendu attendu |
|---|---|---|
| `Button` | défaut, survol, focus, désactivé | `<button>`, 48 px de haut, pleine largeur sur mobile |
| `UrlField` | défaut, focus, erreur, désactivé | `<label>`, aide, `<input type="url">`, message d'erreur |
| `Alert` | erreur, avertissement, information | titre et message |
| `DependencyItem` | ok, introuvable, illisible, cycle, limite atteinte, image, non reconnue | `<li>` : référence, type, `@ref`, origine, statut en texte |

Dessinés hors composants : le bouton secondaire « Annuler » (bord `--color-input`), les liens soulignés, les groupes de workflow et la barre de progression.

## Comportements

- Le formulaire fonctionne avec la touche Entrée. Les espaces autour de l'URL sont retirés.
- Pendant l'analyse, un seul envoi à la fois. La progression est indéterminée : pas de pourcentage inventé.
- Les blocs gris de chargement sont décoratifs (`aria-hidden`). Sans animation si `prefers-reduced-motion`.
- Chaque workflow est un groupe repliable (`<details>`/`<summary>`), ouvert par défaut. Les dépendances transitives sont des `<ul>` imbriquées. Pas de rôle ARIA `tree`.
- Une dépendance déjà présente dans la branche courante est signalée « Cycle » et n'est pas développée à nouveau.
- Les références longues passent à la ligne (`overflow-wrap: anywhere`), sans défilement horizontal ni troncature.
- Le résultat partiel n'est pas une erreur : la liste reste entièrement utilisable.
- En-tête de résultat : « Branche par défaut · commit {7 premiers caractères} », compteurs, « Analyse du {date} à {heure} » (heure locale).

## Types et statuts des références

| Cas | Libellé du type | Statut écrit | Compté « non analysé » |
|---|---|---|---|
| `workflow`, point d'entrée | titre du groupe | | |
| `workflow` cible d'un lien `calls` | Workflow réutilisable | selon la cause | si en échec ou borne |
| `action` | Action | selon la cause | si en échec ou borne |
| `container-image` | Image de conteneur | Contenu non analysé : image de conteneur (texte neutre) | non : c'est normal |
| `unknown` | Type inconnu ; nom = déclaration telle quelle | Référence non reconnue | oui |
| `kind` futur | Autre | selon la cause | si en échec ou borne |

Causes : `not_found` → Introuvable ; `unreadable`, `parse_error`, `file_too_large` → Illisible ; `invalid_reference` → Référence non reconnue ; bornes, `timeout`, `quota_exhausted` → Non analysé : limite atteinte ; cause inconnue → Non analysé.

Un cycle n'est ni un problème ni une troncature : la mention « Cycle : déjà présent plus haut » est neutre, déduite par le front, et ne rend pas le résultat partiel. Le nom d'une image ou d'une référence inconnue est un texte non fiable : aucun HTML brut.

## Compteurs

- **Dépendances uniques** : nombre de nœuds distincts avec `entrypoint: false`, quel que soit le nombre d'occurrences. Images et références inconnues comprises.
- `@v4` et `@v5` comptent pour deux (identité des nœuds de l'[ADR 0003](https://github.com/sbailleul/atelier/blob/main/docs/adr/0003-modele-de-graphe.md)).
- Les points d'entrée sont comptés comme workflows, jamais comme dépendances, même s'ils sont aussi appelés. Le même fichier appelé avec `@ref` est un autre nœud, donc une dépendance.
- Sous un workflow : « {n} dépendances directes », cibles distinctes.
- Références non analysées : nœuds distincts en échec ou arrêtés par une borne, jamais la longueur de `issues` (plafonnée à 100).
- Résultat tronqué : « au moins {n} dépendances uniques ».
- Accorder le singulier et le pluriel ; masquer le compteur de références non analysées à zéro.

## Textes

Le champ et un bouton accompagnent chaque erreur. Le titre est le `h1`, l'intertitre celui de l'`Alert`.

| Cas (statut, `code`) | Titre | Intertitre | Message | Action | Ton |
|---|---|---|---|---|---|
| Accueil | Comprendre les workflows d'un dépôt | | Saisissez l'URL d'un dépôt public pour voir ses workflows et les actions et workflows qu'ils réutilisent. | Analyser | |
| Format invalide (front, ou `400 invalid_repository_url`) | | | Erreur : indiquez une URL de la forme https://github.com/owner/repo. | Analyser | champ |
| Adresse de résultat invalide | Adresse invalide | Cette adresse ne désigne pas un dépôt | Aucune analyse n'a été lancée. Saisissez l'URL d'un dépôt. | Analyser | erreur |
| En cours | Analyse en cours | | Lecture des workflows et des dépendances… Cela peut prendre quelques instants. | Annuler | |
| `404 repository_not_found` | Dépôt introuvable | Impossible de trouver {owner/repo} | Vérifiez l'orthographe. Les dépôts privés ne sont pas pris en charge. | Analyser | erreur |
| `422 no_workflows` | Aucun workflow | {owner/repo} ne contient aucun workflow | Nous n'avons trouvé aucun fichier YAML dans .github/workflows sur la branche par défaut. | Analyser un autre dépôt | information |
| `429 rate_limited` | Limite d'analyses atteinte | Patientez avant la prochaine analyse | Le service permet 3 analyses à la suite, puis une toutes les 6 minutes (10 par heure). Réessayez après {heure} (heure locale). | Réessayer | avertissement |
| `503 provider_quota_exhausted` | Quota GitHub atteint | L'analyse est momentanément indisponible | La limite de requêtes vers GitHub est atteinte. Réessayez après {heure} (heure locale). | Réessayer | avertissement |
| `503 busy` | Service occupé | Trop d'analyses sont en cours | Réessayez dans {n} secondes. | Réessayer | avertissement |
| `504 analysis_timeout` | Analyse trop longue | Rien n'a pu être lu à temps | L'analyse s'est arrêtée après 30 secondes. Réessayez dans quelques instants. | Réessayer | avertissement |
| `502 provider_error` | Analyse impossible | GitHub a répondu de façon inattendue | Le dépôt n'a pas pu être lu. Réessayez dans quelques instants. | Réessayer | erreur |
| `400 invalid_request` | Analyse impossible | La demande n'a pas été comprise | Rechargez la page, puis réessayez. | Recharger la page | erreur |
| Pas de réponse, `500`, code inconnu | Analyse impossible | Une erreur est survenue | Le service n'a pas répondu. Votre saisie est conservée. | Réessayer | erreur |

Heures et délais viennent de `Retry-After` ; l'heure est arrondie à la minute supérieure. Sans cette valeur : « Réessayez plus tard. » (quota), « Réessayez dans quelques minutes. » (débit), « Réessayez dans quelques instants. » (service occupé). Pas de compte à rebours ; le bouton reste actif.

Avertissement « Résultat partiel » : phrases applicables, dans cet ordre.

| Cause | Phrase |
|---|---|
| Quota atteint en cours d'analyse | Le quota GitHub a été atteint pendant l'analyse. |
| Autre borne ou délai | Une limite d'analyse a été atteinte. |
| n ≥ 1, sans troncature | {n} références n'ont pas pu être analysées. Elles sont signalées dans la liste. |
| n ≥ 1, avec troncature | {n} références n'ont pas été analysées et d'autres peuvent manquer. |
| n = 0, avec troncature | D'autres références peuvent manquer. |
| Quota, heure connue | Nouvelle analyse possible après {heure}. |

## Accessibilité (WCAG 2.2 AA)

- Contrastes calculés sur les jetons, dans les deux thèmes : texte d'au moins 5,9:1 ; bord des contrôles d'au moins 4,2:1. `--color-border` est réservé au décor.
- Focus visible : anneau `--color-ring` de 2 px, décalé de 2 px, sur tout élément interactif (boutons, champ, liens, `summary`).
- Cibles : 48 px pour les boutons et le champ ; au moins 24 px de haut pour les liens et `summary`.
- Champ : libellé visible, aide et erreur reliées par `aria-describedby`, `aria-invalid` en erreur. Le focus revient au champ après une erreur de format.
- Annonces : une région `role="status"` présente dès le chargement de la page annonce le début et la fin de l'analyse (avec le nombre de workflows et de problèmes).
- Après la réponse, le focus va au titre `h1` du nouvel état (`tabindex="-1"`). Le titre du document suit l'état.
- L'information ne repose jamais sur la couleur seule : chaque statut est écrit.
- Structure : `header`, `main`, un `h1`, `h2` « Workflows », listes imbriquées.
- Reflux à 320 px sans défilement horizontal.

## Scénarios de tests UI

1. URL vide ou mal formée : erreur sur le champ, aucun appel, adresse inchangée.
2. Envoi par Entrée : adresse `/analyse?repo=owner/repo`, état « en cours », un seul appel.
3. Annuler : retour à la saisie, URL conservée, réponse tardive ignorée.
4. Chaque ligne d'erreur du tableau « Textes » (avec et sans `Retry-After` quand il s'applique) : bon texte, URL conservée, focus sur le titre, aucune relance automatique.
5. Succès : un groupe par workflow, dépendances transitives imbriquées, `@ref` affiché.
6. Partiel : références introuvable, illisible, non reconnue et limite atteinte ; avertissement et compte exacts. Quota en cours d'analyse. Troncature sans référence en échec (pas de « 0 référence »).
7. Cycle : mention affichée, branche non redéveloppée, aucun avertissement si c'est le seul fait notable.
8. Image de conteneur : statut neutre, résultat non partiel. `unknown` et `kind` inconnu : rendu prévu au tableau des types.
9. Compteurs : une dépendance partagée compte une fois ; `@v4` et `@v5` comptent deux fois ; un point d'entrée appelé n'est pas une dépendance.
10. Ouverture directe et rechargement : un appel. Rendu serveur seul et préchargement : aucun appel.
11. `/analyse` sans `repo` ou avec une valeur invalide : écran « Adresse invalide », aucun appel.
12. Retour arrière pendant et après l'analyse, puis avant : champ prérempli, pas de second appel pour un résultat reçu.
13. Parcours complet au clavier, repli d'un groupe compris.

## Besoins de données (à confronter au contrat d'API)

La maquette ne présume pas des noms de champs.

- Cause du statut de chaque nœud non analysé, garantie même au-delà de 100 problèmes ; à défaut, `{n}` et les statuts écrits sont faux.
- Causes de la troncature, y compris quand aucune référence en échec n'existe.
- Quota atteint en cours d'analyse : heure de reprise dans la réponse `200`.
- `Retry-After` transmis jusqu'au navigateur par le serveur du front, pour `429`, `503 provider_quota_exhausted` et `503 busy`.
- Codes d'erreur distincts et lisibles par la machine, y compris l'erreur interne.
- Cache serveur des résultats (ouverture directe, rechargement) : durée, résultats partiels ou en échec mis en cache ou non, réponse du cache décomptée ou non de la limite de débit. `generatedAt` doit rester la date de l'analyse d'origine.
- Annulation : interrompt-elle l'analyse côté serveur ?
- Déjà couverts par le contrat : `Source.revision`, `Node.kind`, `Node.entrypoint`, `Version.requested`, `Edge.kind`.

## Décisions prises et point ouvert

Appliquées ici ([cadrage](../product/cadrage.md)) : URL complète seulement, branche par défaut, dépendances uniques, graphe partiel au quota, 10 analyses par heure (rafale de 3), dépôt dans l'adresse, thème selon le système.

Ouvert : le nom du produit (« atelier » est provisoire).

## Non vérifié

- Aucun test avec des utilisateurs, un lecteur d'écran, au clavier ou en zoom : rien n'est implémenté.
- Reflux à 320 px et zoom à 200 % non maquettés.
- Pas de variante de focus pour les liens, `summary` et « Annuler ». Les maquettes ont été relues par capture seulement.
- Aucune bibliothèque Figma existante recherchée : composants et variables sont locaux au nouveau fichier.
- Les données des écrans sont fictives.
- Écrans 15 à 23 : relus par capture seulement ; pas de version sombre ni, hors 16, de version desktop. Les écrans ne montrent pas l'adresse du navigateur ; aucun prototype entre écrans.
