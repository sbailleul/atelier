# Passation : analyse d'un dépôt (#8, prépare #9)

Fichier Figma (brouillons) : <https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO>

Périmètre : saisie de l'URL, analyse en cours, erreurs, résultat partiel et première vue en liste. Le graphe, le zoom, la recherche, les filtres, le détail d'un nœud et le partage sont hors périmètre.

L'issue #8 exclut l'interface d'exploration : cette maquette prépare le front et le critère « saisie, chargement, vide, erreur » de #9.

## Parcours

1. Saisie de l'URL, puis « Analyser » (ou Entrée).
2. Format invalide : erreur sous le champ, sans appel à l'API.
3. Analyse en cours : « Annuler » revient à la saisie, URL conservée.
4. Issue :
   - succès : liste des workflows et de leurs dépendances ;
   - succès partiel : même liste, avec un avertissement et un statut sur chaque référence concernée ;
   - dépôt introuvable, aucun workflow, quota atteint, erreur inattendue : message, URL conservée, action de reprise.

## Écrans

Mobile : 360 px. Desktop : 1280 px, contenu centré sur 720 px.

| Écran | Mobile | Desktop |
|---|---|---|
| Saisie | [01](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-64) | [10](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-235) (champ avec focus) |
| Saisie invalide | [02](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-77) | |
| Analyse en cours | [03](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-91) | [11](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-248) |
| Dépôt introuvable | [04](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-107) | |
| Aucun workflow (vide) | [05](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-122) | |
| Quota atteint | [06](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-137) | [12](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-264) |
| Erreur inattendue | [07](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-152) | |
| Résultat | [08](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-167) | |
| Résultat partiel | [09](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-195), [14 sombre](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-319) | [13](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-279) |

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

Rayons : `--radius-md` 8 px (contrôles, lignes), `--radius-lg` 12 px (blocs). Espacements : 8, 12, 16, 24 px (échelle Tailwind par défaut). Typographie : pile sans empattement par défaut de Tailwind (Inter dans Figma) ; titre 24 px mobile et 30 px desktop (36 px à l'accueil), corps 16 px, secondaire 14 px.

Limites du fichier Figma (plan Starter, un seul mode par collection) : le thème sombre est une collection séparée `color-dark`, et l'écran 14 est une copie détachée des composants, à titre d'aperçu. Les espacements des écrans sont des valeurs fixes, non liées aux variables.

## Composants

| Composant Figma | Variantes | Rendu attendu |
|---|---|---|
| `Button` | défaut, survol, focus, désactivé | `<button>`, 48 px de haut, pleine largeur sur mobile |
| `UrlField` | défaut, focus, erreur, désactivé | `<label>`, aide, `<input type="url">`, message d'erreur |
| `Alert` | erreur, avertissement, information | titre et message |
| `DependencyItem` | ok, introuvable, illisible, cycle, limite atteinte | `<li>` : référence, type, `@ref`, origine, statut en texte |

Dessinés hors composants : le bouton secondaire « Annuler » (bord `--color-input`), les liens soulignés, les groupes de workflow et la barre de progression.

## Comportements

- Le formulaire fonctionne avec la touche Entrée. Les espaces autour de l'URL sont retirés.
- Pendant l'analyse, un seul envoi à la fois. La progression est indéterminée : pas de pourcentage inventé.
- Les blocs gris de chargement sont décoratifs (`aria-hidden`). Sans animation si `prefers-reduced-motion`.
- Chaque workflow est un groupe repliable (`<details>`/`<summary>`), ouvert par défaut. Les dépendances transitives sont des `<ul>` imbriquées. Pas de rôle ARIA `tree`.
- Une dépendance déjà présente dans la branche courante est signalée « Cycle » et n'est pas développée à nouveau.
- Les références longues passent à la ligne (`overflow-wrap: anywhere`), sans défilement horizontal ni troncature.
- Le résultat partiel n'est pas une erreur : la liste reste entièrement utilisable.

## Textes

| Cas | Titre | Message | Action |
|---|---|---|---|
| Accueil | Comprendre les workflows d'un dépôt | Saisissez l'URL d'un dépôt public pour voir ses workflows et les actions et workflows qu'ils réutilisent. | Analyser |
| Format invalide | | Erreur : indiquez une URL de la forme https://github.com/owner/repo. | Analyser |
| En cours | Analyse en cours | Lecture des workflows et des dépendances… Cela peut prendre quelques instants. | Annuler |
| Introuvable | Dépôt introuvable | Vérifiez l'orthographe. Les dépôts privés ne sont pas pris en charge. | Analyser |
| Aucun workflow | Aucun workflow | Nous n'avons trouvé aucun fichier YAML dans .github/workflows sur la branche analysée. | Analyser un autre dépôt |
| Quota | Quota GitHub atteint | La limite de requêtes vers GitHub est atteinte. Réessayez après {heure} (heure locale). | Réessayer |
| Erreur inattendue | Analyse impossible | Le service n'a pas répondu. Votre saisie est conservée. | Réessayer |
| Partiel | Résultat partiel | {n} références n'ont pas pu être analysées. Elles sont signalées dans la liste. | |

Sans heure de reprise connue : « Réessayez plus tard. ». Accorder le singulier et le pluriel.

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

1. URL vide ou mal formée : erreur sur le champ, aucun appel.
2. Envoi par Entrée : état « en cours », bouton non réutilisable.
3. Annuler : retour à la saisie, URL conservée, réponse tardive ignorée.
4. Introuvable, aucun workflow, quota (avec et sans heure), erreur inattendue : bon texte, URL conservée, focus sur le titre.
5. Succès : un groupe par workflow, dépendances transitives imbriquées, `@ref` affiché.
6. Partiel : avertissement, compte correct, statuts introuvable, illisible, cycle et limite atteinte.
7. Parcours complet au clavier, repli d'un groupe compris.

## Besoins de données (à confronter au contrat d'API)

La maquette ne présume ni des noms de champs, ni des routes, ni du mode synchrone ou asynchrone.

- Dépôt : propriétaire, nom, URL canonique, branche ou commit analysé.
- Totaux : workflows, dépendances (préciser : références uniques ou occurrences), problèmes.
- Nœuds : identifiant stable, type (workflow, workflow réutilisable, action), libellé ou chemin, dépôt d'origine, `@ref`, local ou externe.
- Distinction des points d'entrée (workflows du dépôt analysé).
- Liens : source, cible, de quoi reconstruire l'arborescence, y compris les nœuds partagés et les cycles.
- Statut par référence : résolue, introuvable, illisible, non analysée (limite) ; cycle (fourni ou déduit par le front).
- Résultat partiel : indicateur et causes (référence en échec, profondeur, taille, quota atteint en cours d'analyse).
- Erreurs distinctes et lisibles par la machine : URL invalide, hébergeur non pris en charge, dépôt introuvable ou privé, aucun workflow, quota GitHub, limite de débit du service, erreur interne.
- Quota et débit : date et heure de reprise.
- Progression : existe-t-il des étapes ou des compteurs ? Sinon, indéterminée. L'annulation interrompt-elle l'analyse côté serveur ?
- Optionnel : lien vers le fichier source de chaque nœud (pour #9).

## Points à trancher

1. Accepter `owner/repo` ou une URL sans `https://`, ou une URL vers une branche ? La maquette exige `https://github.com/owner/repo`.
2. Branche analysée : branche par défaut seulement ?
3. Compte des dépendances : uniques ou occurrences ?
4. Quota atteint en cours d'analyse : résultat partiel (proposé) ou erreur ?
5. Limite de débit du service : même écran que le quota, avec un texte distinct (non maquetté) ?
6. URL du résultat : reflète-t-elle le dépôt, avant les liens partageables ?
7. Thème sombre : préférence système seule (proposé) ou bascule ?
8. Nom du produit (« atelier » est provisoire).

## Non vérifié

- Aucun test avec des utilisateurs, un lecteur d'écran, au clavier ou en zoom : rien n'est implémenté.
- Reflux à 320 px et zoom à 200 % non maquettés.
- Pas de variante de focus pour les liens, `summary` et « Annuler ». Les maquettes ont été relues par capture seulement.
- Aucune bibliothèque Figma existante recherchée : composants et variables sont locaux au nouveau fichier.
- Les données des écrans sont fictives.
