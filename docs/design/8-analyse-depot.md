# Passation : analyse d'un dépôt (#8, prépare #9)

Fichier Figma (brouillons) : <https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO>

Périmètre : saisie de l'URL, analyse en cours, erreurs, et résultat présenté **d'abord en graphe**, avec la liste imbriquée comme équivalent accessible. Le détail minimal d'un nœud et les commandes de zoom de base sont inclus ; le zoom avancé, la recherche, les filtres et le partage ne le sont pas (voir « Ce qui est dans #8 et dans #9 »).

L'issue #8 exclut l'interface d'exploration : cette maquette prépare le front (#9) et ses critères « saisie, chargement, vide, erreur ».

**Langues** : l'interface est en anglais et en français dès la V1 (voir « Langues » et « Textes »). Ailleurs dans ce document, les libellés cités entre guillemets sont les versions françaises ; le tableau « Textes » fait foi pour les deux langues. La documentation du dépôt n'est pas traduite.

## Ce qui est dans #8 et dans #9

| Sujet | Conçu dans cette passation | Issue qui le livre |
|---|---|---|
| Vue du résultat : graphe par défaut partout, liste équivalente, bascule | oui | #9 |
| Graphe : nœuds typés, liens typés, points d'entrée, non analysés avec cause, cycles, résultat partiel | oui | #9 |
| Sélection, détail minimal, clavier, alternative textuelle | oui | #9 |
| Zoom + / −, Ajuster, flèches de déplacement, gestes à deux doigts | oui | #9 |
| Comportement des grands graphes (jusqu'à 300 nœuds) | oui, critères mesurables à vérifier | #9 |
| Zoom avancé (molette fine, minicarte, zoom sur la sélection) | non | #9 |
| Recherche et filtres | non | #9 |
| Détail enrichi (occurrences, fichier source, chaîne d'appel) | non | #9 |
| Lien d'instantané | non | #10 |
| Contrat d'API : `nodes`, `edges`, `summary`, `truncationCauses` tels quels, aucune position | consommé | #8 |
| Fonction serveur du front (POST, relais de `retryAfter`) | décrite dans l'ADR 0005 | #9 |

Ce qui change pour les issues :
- **#8** (API et contrat) : rien de plus que les champs listés dans « Besoins de données » ; la fonction serveur du front est assignée à #9.
- **#9** : sa vue en liste n'est plus la vue principale mais l'équivalent du graphe ; elle gagne la bascule, la sélection synchronisée (« Voir dans la liste ») et la bibliothèque de rendu retenue (voir plus bas). Ses critères d'acceptation « graphe, détail d'un nœud, clavier » sont à confronter à ce document avant développement.

## Parcours

1. Sur `/`, saisie de l'URL complète, puis « Analyser » (ou Entrée).
2. Format invalide : erreur sous le champ, sans appel à l'API, adresse inchangée.
3. Format valide : navigation vers `/analyse?repo=<owner>/<repo>` (nouvelle entrée d'historique). C'est cette page qui lance l'analyse.
4. Analyse en cours : « Annuler » revient à la saisie, URL conservée. L'analyse se termine côté serveur ([ADR 0005](https://github.com/sbailleul/atelier/blob/main/docs/adr/0005-bornes-et-debit.md)) ; l'écran l'ignore.
5. Issue, toujours sur la même adresse :
   - succès : graphe des workflows et de leurs dépendances (branche indiquée par `source.branch`), liste équivalente à un geste ;
   - succès partiel (référence en échec, borne, délai, quota atteint en cours de route) : même graphe, avec un avertissement ;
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
- Retour arrière depuis `/analyse` : retour à `/`, champ prérempli avec la dernière URL envoyée. Pendant le chargement, il vaut « Annuler » : attente abandonnée côté navigateur, réponse tardive ignorée, analyse terminée côté serveur.
- Retour puis avant, dans la même visite : un résultat déjà reçu est réaffiché sans nouvel appel. Une erreur n'est pas relancée automatiquement.
- « Annuler » : va à `/` en remplaçant l'entrée courante, champ prérempli (fonctionne aussi après une ouverture directe).
- « Analyser un autre dépôt » : lien vers `/`, champ vide.
- Sur un écran d'erreur, envoyer la même URL relance l'analyse sur la même adresse ; une autre URL ouvre la nouvelle adresse.
- Aucune relance automatique, quelle que soit l'erreur, et aucun compte à rebours.
- Une analyse admise par le serveur consomme un jeton de débit même si elle échoue ou est annulée ; une réponse du cache ne consomme rien. Relancer tout de suite après « Annuler », avant la fin de l'analyse, peut donc en consommer un second.

## États de la page de résultat

| État | Déclencheur | Titre du document | Écran |
|---|---|---|---|
| En cours | adresse valide, sans réponse | Analyse de owner/repo | 03, 11 |
| Succès | `200`, ni problème ni troncature | owner/repo | 08, 23 |
| Partiel | `200` avec `truncated` vrai ou `summary.missing` non nul | owner/repo, résultat partiel | 09, 13, 14, 22 |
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
| Image de conteneur et référence inconnue (liste) | [23](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=6-253) | |
| Graphe, succès | [26](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=10-346) | [24](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=10-221) |
| Graphe, partiel, nœud non analysé sélectionné | [27](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=10-400) | [25](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=10-276) |
| Graphe, 300 nœuds, petit écran | [28](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=12-333) | |
| Graphe, disposition en cours | [31](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=21-358) | [32](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=21-430) |
| Graphe partiel en anglais | [29](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=13-570) | |
| Accueil en anglais, 320 px | [30](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=13-655) | |

Le sélecteur de langue figure sur [01](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-64), [10](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-235), 29 et 30. Il appartient à l'en-tête de **tous** les écrans ; les autres maquettes ne sont pas reprises ni dupliquées.

Les écrans de liste 08, 09, 13, 22 et 23 montrent l'onglet « Liste » sélectionné : ils sont l'équivalent accessible du graphe. Les écrans 24 à 28 montrent l'onglet « Graphe », ouvert par défaut sur toutes les largeurs. Les mises en page de 24 et 25 comptent 1280 px de large, contenu à 1200 px (le graphe a besoin de la largeur ; le reste de l'application reste centré sur 720 px).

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
| `GraphNode` | normal, point d'entrée, non analysé, image | `<button>` focusable, 176 px de large, contour épais bleu (entrée), tireté ambre (non analysé), pointillé gris (image), cause écrite |
| `LanguageSwitch` | anglais actif, français actif | deux options dans l'en-tête, voir « Langues » |
| `ViewTabs` | graphe (par défaut), liste | `role="tablist"`, deux `role="tab"`, 48 px de haut, indicateur sous l'onglet actif |

Dessinés hors composants : le bouton secondaire « Annuler » (bord `--color-input`), les liens soulignés, les groupes de workflow et la barre de progression.

## Vue graphe

### Vue par défaut
Le graphe est la vue par défaut sur toutes les largeurs, mobile compris. La liste est l'équivalent accessible, à un toucher (onglet « Liste », 48 px de haut). Le choix de l'utilisateur est conservé dans la visite (mémoire), pas entre deux visites. Aucun repli automatique vers la liste, quelle que soit la taille du graphe.

### Graphe sur petit écran (360 px)
Écrans [26](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=10-346), [27](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=10-400) et [28](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=12-333).

- **Conflit défilement / déplacement** : un doigt fait défiler la page, deux doigts déplacent et zooment le graphe, un toucher sélectionne. Une ligne d'aide le dit sous le graphe. Les réglages de la bibliothèque ne suffisent pas ([essai du graphe](https://github.com/sbailleul/atelier/blob/08079bfa62de8f8d146eff5ceefd1344850bfd63/docs/veille/2026-12.md) (PR #40)) : le filtre qui retient les contacts à un seul doigt est adopté **sous réserve d'un essai sur un iPhone et un Android réels**. S'il échoue, la maquette est à revoir.
- **Alternatives sans geste (WCAG 2.5.7, 2.5.1)** : boutons Zoom +, Zoom −, Ajuster, et quatre flèches de déplacement (←, ↑, ↓, →), toutes à un seul pointeur et sans glisser. Mêmes commandes au clavier. Elles sont placées **sous** le graphe, jamais par-dessus (elles masqueraient des nœuds et le lien d'attribution), sur mobile comme sur desktop (écrans 24 et 25), où le glisser à la souris reste possible.
- **Tailles de cible (2.5.8)** : boutons de commande de 48 px ; nœuds de 60 px de haut au zoom 1 ; zoom minimal 0,4 pour qu'un nœud reste à 24 px de haut au moins. Sous 0,6, seul le nom est affiché (le type et la version sont dans le détail).
- **Hauteur du graphe** : la plus petite de 70 % de la hauteur de la fenêtre et 480 px, minimum 360 px, pour que la page reste défilable autour.
- **Sélection** : toucher un nœud le sélectionne et le recentre dans la partie haute du graphe ; le détail est une carte sous le graphe, amenée dans la vue (sans animation si `prefers-reduced-motion`). Le nœud sélectionné n'est jamais masqué par la carte.
- **Grand nombre de nœuds (jusqu'à 300)** : tous les nœuds sont rendus dans le DOM ; le rendu des seuls nœuds visibles est abandonné (il démonte le nœud qui a le focus et ralentit le clavier). Quand le graphe entier ne tient pas dans le cadre au zoom 0,6, un bandeau d'information « Grand graphe : {n} nœuds » le dit et renvoie vers « Ouvrir la liste » (écran 28).
- **Critères d'acceptation pour #9** (300 nœuds et 1 000 liens) : disposition calculée hors du fil principal, saisie et onglets restant réactifs (aucun blocage de plus de 200 ms) ; état « disposition en cours » ci-dessous ; déplacement et zoom à 30 images par seconde au moins ; focus clavier visible et jamais masqué ; « Ajuster » conforme au cadrage ci-dessous ; aucune perte d'information entre graphe et liste. La durée de la disposition n'a pas de seuil d'acceptation : avec `elkjs`, l'[ADR 0007](https://github.com/sbailleul/atelier/blob/ebae7885f57308606ff909dca0afc401b2fbc177/docs/adr/0007-rendu-du-graphe.md) attend environ 1,5 s sur téléphone simulé (moteur à charger compris) et environ 3 s au pire cas, hors téléchargement.

### Disposition en cours
Écrans [31](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=21-358) (mobile) et [32](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=21-430) (desktop). Le graphe reste la vue par défaut ; la disposition est calculée en arrière-plan. **Aucune bascule automatique** vers la liste.

- Ce qui reste utilisable : en-tête, compteurs, avertissement de résultat partiel, onglets et liste (elle n'attend aucun calcul).
- Dans le cadre du graphe, à sa taille définitive (pas de saut de page) : « Préparation du graphe… », le nombre de nœuds et de liens, une barre indéterminée (fixe si `prefers-reduced-motion`), sans pourcentage ni durée estimée. Le cadre porte `aria-busy="true"`.
- L'indicateur n'apparaît qu'après 300 ms, pour ne pas clignoter sur un petit graphe.
- L'attente couvre le téléchargement du moteur (environ 2 s de plus à la première visite sur un réseau à 1,6 Mbit/s), son chargement et le calcul.
- **Après 5 s** s'ajoute « C'est plus long que prévu. La liste est déjà complète. » Le seuil reste au-dessus des temps attendus (1,5 s, 3 s au pire) ; seul un réseau ou un appareil lent l'atteint. Le calcul continue, y compris si l'utilisateur est sur la liste. Pas de bouton d'annulation.
- Lien « Voir la liste » **sous** le cadre. Il ouvre l'onglet Liste et reste en place après le calcul : le focus posé dessus n'est donc jamais perdu.
- Zoom, flèches, détail et aide tactile n'apparaissent qu'avec le graphe.
- **Quand le graphe est prêt** : sur l'onglet Graphe, il remplace l'indicateur sur place ; sur l'onglet Liste, rien ne bascule et le libellé de l'onglet devient « Graphe · prêt » jusqu'à sa première ouverture. Dans les deux cas le focus et le défilement ne bougent pas.
- Annonces, dans la région `role="status"` : au début (après 300 ms), à 5 s, puis à la fin. Une seule fois chacune.
- Si le téléchargement du moteur ou le calcul échoue : « Le graphe n'a pas pu être dessiné. La liste est complète. » dans le cadre, annoncé ; le lien « Voir la liste » reste. Pas de relance automatique.
- Un changement de langue recalcule la disposition (hauteur des nœuds) et repasse par cet état.

### Cadrage de « Ajuster »
« Ajuster » s'applique aussi au premier affichage. L'essai montre qu'un cadrage automatique sur les points d'entrée et leur premier niveau peut n'en laisser **aucun** à l'écran (40 points d'entrée) : le front calcule lui-même le cadre.

1. Si le graphe entier tient au zoom 0,6 ou plus : le montrer en entier, centré, sans dépasser le zoom 1.
2. Sinon : zoom 0,6, **ancré en haut à gauche sur le point d'entrée le plus haut** de la disposition (à hauteur égale, le plus à gauche), à 16 px des bords. Au moins ce point d'entrée est entièrement visible ; ses voisins suivent selon la place. Ne jamais centrer sur la boîte englobante d'un groupe de nœuds.

Le zoom est borné par le front (0,4 à 2) : un cadre posé par programme n'applique pas les bornes de la bibliothèque.

### Contenu du graphe
- **Nœuds** : un par entrée de `nodes` (workflow, action, image de conteneur, inconnu, `kind` futur : style par défaut). Lignes : type et point d'entrée (« Point d'entrée »), nom, dépôt et version, statut écrit si le nœud n'est pas `analyzed`.
- **Points d'entrée** : contour épais et mention « Point d'entrée » ; jamais la couleur seule.
- **Non analysés** : contour tireté et cause écrite (« Introuvable », « Illisible », « Non analysé : limite atteinte », « Référence non reconnue »). Une image (`not_followed`) est neutre : contour pointillé, « Contenu non analysé : image de conteneur », sans compter comme manque.
- **Liens** : flèche de la source vers la cible. Trait plein pour `calls` (workflow réutilisable), pointillé pour `uses` (action) ; un `kind` futur prend le trait plein. Légende toujours visible sous le graphe. `assumed` : trait pointillé fin et mention « supposé » dans le détail.
- **Cycles** : un lien qui revient sur un nœud déjà présent est dessiné normalement ; le détail du nœud écrit « Fait partie d'un cycle ». Ce n'est ni un problème ni une troncature.
- **Résultat partiel** : même avertissement que dans la liste, au-dessus de l'onglet. Les éléments omis (`summary.omitted`) n'ont pas de nœud et ne sont pas dessinés ; l'avertissement les compte.
- Les noms longs passent à la ligne dans le nœud, sans troncature ; le nom complet est dans le détail.

### Sélection et détail minimal
- Cliquer ou activer (Entrée, Espace) un nœud le sélectionne : anneau de 2 px décalé de 2 px. Un second clic ou Échap désélectionne.
- Détail minimal ([25](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=10-276), [27](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=10-400)) : nom, type, dépôt et version demandée, statut avec cause en toutes lettres, « Appelé par », « Appelle » (déduits de `edges`), lien « Ouvrir sur GitHub (nouvel onglet) » si `url` existe, lien « Voir dans la liste ».
- Si `summary.omitted.edges` > 0, « Appelé par » et « Appelle » peuvent être incomplets : le détail ajoute « D'autres liens peuvent manquer. » sous ces deux lignes.
- Desktop : panneau de 324 px à droite du graphe. Mobile : carte sous le graphe, amenée dans la vue.
- Sans sélection : « Sélectionnez un nœud (clic ou Entrée) pour voir son détail. »
- « Voir dans la liste » ouvre l'onglet Liste, déplie le groupe concerné et place le focus sur la première occurrence du nœud.
- Le détail ne montre ni occurrences ni fichier source : #9.

### Clavier
- Une seule étape de Tab sur les nœuds (focus itinérant : un seul nœud a `tabindex="0"`) ; puis le lien d'attribution de la bibliothèque, les commandes, le détail.
- Dans le graphe : → premier enfant (cible d'un lien sortant), ← parent, ↑ et ↓ nœud frère précédent ou suivant, Début et Fin premier et dernier nœud, Entrée ou Espace sélectionne, Échap ferme le détail et garde le focus sur le nœud.
- `+`, `-` et `0` zooment, dézooment et ajustent ; les boutons font de même. Le déplacement du cadre suit le focus ; aucun déplacement n'est exigé à la souris ou au doigt (flèches à l'écran).
- **Ordre des nœuds** (DOM, tabulation, liste) : celui de `nodes`, que le contrat 0.5.0 et l'[ADR 0003](https://github.com/sbailleul/atelier/blob/main/docs/adr/0003-modele-de-graphe.md) garantissent (parcours en largeur ; points d'entrée par `path`, cibles par `namespace`, `path`, `version.requested`) et que le front ne recalcule pas. `edges` est aussi trié. Le front calcule seulement le frère précédent ou suivant : les voisins d'un nœud (cibles de ses liens sortants, ou sources de ses liens entrants), pris dans l'ordre de `nodes`. Début et Fin sont le premier et le dernier de `nodes`.
- Anneau de focus 2 px, jamais masqué par le panneau de détail ni les commandes (WCAG 2.4.11). Nœuds de 60 px de haut au moins, boutons de 48 px (2.5.8).
- `prefers-reduced-motion` : le cadre se déplace sans animation.

### Contraintes de la bibliothèque
Relevées par l'[essai du graphe](https://github.com/sbailleul/atelier/blob/08079bfa62de8f8d146eff5ceefd1344850bfd63/docs/veille/2026-12.md) (PR #40) ; elles complètent l'[ADR 0007](https://github.com/sbailleul/atelier/blob/ebae7885f57308606ff909dca0afc401b2fbc177/docs/adr/0007-rendu-du-graphe.md).

- **Attribution** : le lien « React Flow », en bas à droite du cadre, reste (le retirer demande un abonnement). C'est un **second arrêt de Tab**, après les nœuds et avant les commandes ; l'ordre est donc : onglets, graphe (un nœud), attribution, commandes, détail. Rien ne le recouvre. Son nom accessible est en anglais et n'est pas traduisible : écart accepté à la règle des textes traduits.
- **`role="application"`** : la bibliothèque l'impose à son conteneur. Un lecteur d'écran y passe en mode application : le curseur virtuel ne lit plus le contenu. Conséquences exigées : toute information du cadre est portée par le nom d'un nœud focalisable (la mention de cycle comprise) ; légende, avertissement, aide, détail et lien vers la liste restent **hors** du cadre ; le groupe nommé qui l'entoure annonce que la vue Liste a le même contenu. La liste est l'équivalent que l'on parcourt librement.

### Alternative textuelle
- La liste imbriquée est l'équivalent complet : mêmes nœuds, mêmes statuts, mêmes causes, même résultat partiel. Elle est à un geste (onglet « Liste »).
- Conteneur du graphe : `role="group"` avec `aria-label` « Graphe des dépendances de {owner/repo} : {summary.workflows} workflows, {summary.dependencies} dépendances uniques. La vue Liste présente le même contenu. »
- Chaque nœud est un `<button>` avec `aria-pressed` et un `aria-label` complet : « {type} {nom}, version {ref}, {point d'entrée | appelé par {n} nœuds}, {analysé | non analysé : {cause}} ».
- Les liens dessinés sont décoratifs (`aria-hidden`) : la relation est donnée par « Appelé par » et « Appelle » dans le détail, et par l'imbrication de la liste.
- Le détail est une région `aria-live="polite"` : la sélection annonce le nom et le statut, sans déplacer le focus.

### Mise en page et bibliothèque
- **Mise en page côté client**, en couches de gauche à droite depuis les points d'entrée. Le contrat ne porte aucune position. Les nœuds et liens sont insérés dans l'ordre du contrat, déjà garanti, sans nouveau tri. Le calcul se fait dans un Web Worker (voir « Disposition en cours »). La mesure d'`elkjs` donne des positions identiques à graine fixée et accepte les cycles ; disposition identique, cycles sans chevauchement et « Ajuster » restent à revérifier dans l'application. Un lien d'instantané (#10) garantit le même document, pas une disposition identique. Le serveur n'a rien à calculer, et un graphe mis en cache (ADR 0005) reste utilisable tel quel.
- **Retenu** ([ADR 0007](https://github.com/sbailleul/atelier/blob/ebae7885f57308606ff909dca0afc401b2fbc177/docs/adr/0007-rendu-du-graphe.md), option B, validée par l'utilisateur) : `@xyflow/react` pour le rendu (nœuds en composants React, donc boutons et textes réels) et `elkjs` pour la mise en page en couches, chargé seulement à l'affichage du graphe. Cytoscape.js et Sigma dessinent en canvas (ni texte ni focus dans le DOM) : écartés. Le zoom minimal de 0,4 est à régler (le défaut de la bibliothèque n'a pas été relu).
- **Lecture seule en V1, édition ensuite** : après la V1, l'utilisateur pourra déplacer des nœuds, les annoter, ajouter ou retirer des nœuds et des liens, et corriger leurs données, le tout conservé dans le lien partagé (issue #20 ; voir « Après la V1 » du [cadrage](../product/cadrage.md)). Cette passation ne conçoit aucune édition. `GraphNode` ne la ferme pas : un nœud est un bouton à état (sélectionné), ses lignes de texte et son contour sont des variantes, une position peut être portée par le nœud.
- **Non vérifié** : appareils réels, Safari, Firefox, lecteur d'écran, zoom du navigateur à 200 %, aspect des dispositions d'`elkjs`, son Web Worker dans l'application et sa durée sur un vrai téléphone ; délai clavier instable sur téléphone simulé (38 à 122 ms pour 100 visés).

### Licences tierces (proposition)
`elkjs` est sous EPL-2.0 : l'[ADR 0007](https://github.com/sbailleul/atelier/blob/ebae7885f57308606ff909dca0afc401b2fbc177/docs/adr/0007-rendu-du-graphe.md) exige un fichier de notices servi par l'application (mentions, texte de la licence, accès au code source) et un lien traduit vers lui depuis l'interface. Emplacement proposé, à livrer avec le graphe (#9) :

- un lien « Licences tierces (en anglais, nouvel onglet) » / « Third-party notices (new tab) » dans un pied de page présent sur tous les écrans, après le contenu principal, hors du cadre du graphe ;
- il ouvre le fichier de notices dans un nouvel onglet, pour ne pas perdre le résultat (`hreflang="en"`) ; dernier arrêt de Tab de la page, 24 px de haut au moins, jetons de lien existants.

## Comportements

- Le formulaire fonctionne avec la touche Entrée. Les espaces autour de l'URL sont retirés.
- Pendant l'analyse, un seul envoi à la fois. La progression est indéterminée : pas de pourcentage inventé.
- Les blocs gris de chargement sont décoratifs (`aria-hidden`). Sans animation si `prefers-reduced-motion`.
- La liste est l'équivalent du graphe, pas une vue secondaire : elle reste complète et soignée.
- Chaque workflow est un groupe repliable (`<details>`/`<summary>`), ouvert par défaut. Les dépendances transitives sont des `<ul>` imbriquées. Pas de rôle ARIA `tree`.
- Une dépendance déjà présente dans la branche courante est signalée « Cycle » et n'est pas développée à nouveau.
- Les références longues passent à la ligne (`overflow-wrap: anywhere`), sans défilement horizontal ni troncature.
- Le résultat partiel n'est pas une erreur : la liste reste entièrement utilisable.
- En-tête de résultat : « Branche {source.branch} · commit {7 premiers caractères de source.revision} », compteurs, « Analyse du {date} à {heure} » (heure locale, `generatedAt`). Le nom de branche est un texte non fiable.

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

Les nombres viennent de `summary`, calculés par le serveur. Le front ne compte jamais avec `issues` (plafonné à 100) et ne recalcule pas ce que `summary` fournit.

- **Workflows** : `summary.workflows`. Si `summary.omitted.entrypoints` > 0 : « {workflows} workflows affichés sur {workflows + omitted.entrypoints} ».
- **Dépendances uniques** : `summary.dependencies` (nœuds distincts avec `entrypoint: false`). `@v4` et `@v5` comptent pour deux ([ADR 0003](https://github.com/sbailleul/atelier/blob/main/docs/adr/0003-modele-de-graphe.md)). Un point d'entrée appelé n'est pas une dépendance. Si `truncated` ou `summary.omitted.dependencies` > 0 : « au moins {dependencies + omitted.dependencies} dépendances uniques » (la valeur 1000 de `omitted` signifie déjà « 1000 ou plus »).
- **Éléments non analysés `{n}`** : `summary.missing`. Il inclut les nœuds en échec ou arrêtés par une borne et les workflows et dépendances omis, mais ni les liens omis ni les images de conteneur (`not_followed`). Si `truncated`, c'est un minimum. Masqué à zéro.
- Sous un workflow : « {n} dépendances directes », cibles distinctes d'après les liens affichés.
- Accorder le singulier et le pluriel.

## Langues

La solution technique relève de l'[ADR 0008](https://github.com/sbailleul/atelier/blob/0e67b1795ad19e84c3e3abbc4fa78026e71d64e1/docs/adr/0008-internationalisation.md) (accepté) : ce document ne fixe que le comportement attendu.

### Choix de la langue
- Anglais par défaut. Français si, parmi les langues préférées du navigateur prises dans l'ordre, la première prise en charge est le français (`fr`, `fr-CA`, etc.). Exemples : `de, fr, en` donne le français ; `en-GB, fr` donne l'anglais ; `de` seul donne l'anglais.
- Un choix fait avec le sélecteur l'emporte sur le navigateur et est retenu sur l'appareil pour les visites suivantes (ADR 0008 : cookie d'un an, posé seulement quand le visiteur choisit).
- Le premier rendu est déjà dans la bonne langue : pas d'affichage en anglais qui bascule ensuite.
- L'adresse `/analyse?repo=` ne porte pas la langue : un lien partagé s'affiche dans la langue de celui qui l'ouvre (comme dans l'ADR 0008).

### Sélecteur
- Emplacement : à droite de l'en-tête, sur mobile comme sur desktop ; premier élément interactif après le nom du produit. Pas de menu : les deux options restent visibles.
- Libellés : « English » et « Français », chacun écrit dans sa langue. Ni drapeau ni code seul.
- Groupe nommé (« Language » ou « Langue » selon la langue active). L'option active porte `aria-current="true"`, un soulignement et une graisse plus forte (pas la couleur seule). Chaque option porte son attribut `lang`.
- Cibles de 44 px de haut ; focus visible ; activables à Entrée.
- Changer de langue ne relance **aucune** analyse et ne change ni l'état, ni la saisie, ni l'onglet, ni le nœud sélectionné. Le focus reste sur le sélecteur ; la région `role="status"` annonce le changement dans la nouvelle langue. Le titre du document suit.

### Attributs `lang`
- `<html lang="en">` ou `<html lang="fr">`, mis à jour au changement (WCAG 3.1.1). Le front pose aujourd'hui `lang="fr"` en dur (`frontend/src/routes/__root.tsx`) : à changer.
- Noms de dépôts, chemins, `@ref`, URL et noms issus des YAML ne sont jamais traduits (`translate="no"`).
- L'API ne porte pas de texte d'interface (ADR 0008) : le texte vient du `code`, de `reason` et de `truncationCauses`. `Problem.title` et `Problem.detail` ne sont jamais affichés ; `Issue.message` est retiré du contrat (0.6.0).

### Dates, heures et nombres
- Formatage selon la langue de l'interface seule (ADR 0008), sans tenir compte de la région du navigateur : un visiteur `en-GB` voit le format américain. Fuseau du visiteur, donc jamais au rendu serveur. Aucun format écrit à la main.

| Donnée | Interface anglaise | Interface française |
|---|---|---|
| `{date}` (date moyenne) | Dec 5, 2026 | 5 déc. 2026 |
| `{time}` (heure courte) | 2:05 PM | 14:05 |
| Nombre | 1,000 | 1 000 (espace insécable) |

- `{time}` d'une reprise est arrondie à la minute supérieure. Si elle tombe un autre jour, la date précède l'heure.

### Pluriels
Chaque texte compté a ses formes complètes ; aucune phrase n'est assemblée mot à mot, aucun « (s) ». En français, 0 et 1 sont au singulier ; en anglais, seul 1. Toute autre catégorie renvoyée par la plateforme (`many` en français) prend la forme « autres ».

| Texte | EN, 1 | EN, autres | FR, 0 ou 1 | FR, autres |
|---|---|---|---|---|
| Workflows | {n} workflow | {n} workflows | {n} workflow | {n} workflows |
| Workflows omis (accord sur `{total}`) | {shown} of {total} workflow shown | {shown} of {total} workflows shown | {shown} workflow affiché sur {total} | {shown} workflows affichés sur {total} |
| Dépendances | {n} unique dependency | {n} unique dependencies | {n} dépendance unique | {n} dépendances uniques |
| Dépendances, minimum | at least {n} unique dependency | at least {n} unique dependencies | au moins {n} dépendance unique | au moins {n} dépendances uniques |
| Non analysés | {n} item not analyzed | {n} items not analyzed | {n} élément non analysé | {n} éléments non analysés |
| Directes | {n} direct dependency | {n} direct dependencies | {n} dépendance directe | {n} dépendances directes |
| Délai | Try again in {n} second. | Try again in {n} seconds. | Réessayez dans {n} seconde. | Réessayez dans {n} secondes. |
| Grand graphe | Large graph: {n} node | Large graph: {n} nodes | Grand graphe : {n} nœud | Grand graphe : {n} nœuds |
| Appelé par (nom accessible) | called by {n} node | called by {n} nodes | appelé par {n} nœud | appelé par {n} nœuds |

## Textes

### Communs, saisie et analyse

| Emplacement | English | Français |
|---|---|---|
| Groupe du sélecteur | Language | Langue |
| Titre d'accueil | Understand a repository's workflows | Comprendre les workflows d'un dépôt |
| Introduction | Enter the URL of a public repository to see its workflows and the actions and workflows they reuse. | Saisissez l'URL d'un dépôt public pour voir ses workflows et les actions et workflows qu'ils réutilisent. |
| Libellé du champ | GitHub repository URL | URL du dépôt GitHub |
| Aide du champ | Public repository. Example: https://github.com/owner/repo | Dépôt public. Exemple : https://github.com/owner/repo |
| Indication dans le champ | https://github.com/… | https://github.com/… |
| Bouton | Analyze | Analyser |
| Sans JavaScript | JavaScript is required to analyze a repository. | JavaScript est nécessaire pour analyser un dépôt. |
| Titre en cours | Analysis in progress | Analyse en cours |
| Message en cours | Reading workflows and dependencies… This may take a moment. | Lecture des workflows et des dépendances… Cela peut prendre quelques instants. |
| Annulation | Cancel | Annuler |

### Erreurs

Le champ et un bouton accompagnent chaque erreur. Le titre est le `h1`, l'intertitre celui de l'`Alert`.

| Cas (statut, `code`) ; ton | | Titre | Intertitre | Message | Action |
|---|---|---|---|---|---|
| Format invalide (front, `400 invalid_repository_url`) ; champ | EN | | | Error: enter a URL like https://github.com/owner/repo. | Analyze |
| | FR | | | Erreur : indiquez une URL de la forme https://github.com/owner/repo. | Analyser |
| Autre hébergeur (front, `400 unsupported_host`) ; champ | EN | | | Error: only github.com repositories are supported. Enter a URL like https://github.com/owner/repo. | Analyze |
| | FR | | | Erreur : seuls les dépôts github.com sont pris en charge. Indiquez une URL de la forme https://github.com/owner/repo. | Analyser |
| Adresse de résultat invalide ; erreur | EN | Invalid address | This address does not point to a repository | No analysis was started. Enter a repository URL. | Analyze |
| | FR | Adresse invalide | Cette adresse ne désigne pas un dépôt | Aucune analyse n'a été lancée. Saisissez l'URL d'un dépôt. | Analyser |
| `404 repository_not_found` ; erreur | EN | Repository not found | Could not find {repo} | Check the spelling. Private repositories are not supported. | Analyze |
| | FR | Dépôt introuvable | Impossible de trouver {repo} | Vérifiez l'orthographe. Les dépôts privés ne sont pas pris en charge. | Analyser |
| `422 no_workflows` ; information | EN | No workflows | {repo} has no workflows | We found no YAML file in .github/workflows on the default branch. | Analyze another repository |
| | FR | Aucun workflow | {repo} ne contient aucun workflow | Nous n'avons trouvé aucun fichier YAML dans .github/workflows sur la branche par défaut. | Analyser un autre dépôt |
| `429 rate_limited` ; avertissement | EN | Analysis limit reached | Wait before your next analysis | The service allows 3 analyses in a row, then one every 6 minutes. Try again after {time} (local time). | Try again |
| | FR | Limite d'analyses atteinte | Patientez avant la prochaine analyse | Le service permet 3 analyses à la suite, puis une toutes les 6 minutes. Réessayez après {time} (heure locale). | Réessayer |
| `503 provider_quota_exhausted` ; avertissement | EN | GitHub quota reached | Analysis is temporarily unavailable | The limit of requests to GitHub has been reached. Try again after {time} (local time). | Try again |
| | FR | Quota GitHub atteint | L'analyse est momentanément indisponible | La limite de requêtes vers GitHub est atteinte. Réessayez après {time} (heure locale). | Réessayer |
| `503 busy` ; avertissement | EN | Service busy | Too many analyses are running | Try again in {n} seconds. | Try again |
| | FR | Service occupé | Trop d'analyses sont en cours | Réessayez dans {n} secondes. | Réessayer |
| `504 analysis_timeout` ; avertissement | EN | Analysis took too long | Nothing could be read in time | The analysis stopped after 30 seconds. Try again in a moment. | Try again |
| | FR | Analyse trop longue | Rien n'a pu être lu à temps | L'analyse s'est arrêtée après 30 secondes. Réessayez dans quelques instants. | Réessayer |
| `502 provider_error` ; erreur | EN | Analysis failed | GitHub sent an unexpected response | The repository could not be read. Try again in a moment. | Try again |
| | FR | Analyse impossible | GitHub a répondu de façon inattendue | Le dépôt n'a pas pu être lu. Réessayez dans quelques instants. | Réessayer |
| `400 invalid_request` ; erreur | EN | Analysis failed | The request was not understood | Reload the page, then try again. | Reload page |
| | FR | Analyse impossible | La demande n'a pas été comprise | Rechargez la page, puis réessayez. | Recharger la page |
| `500 internal_error`, code inconnu ; erreur | EN | Analysis failed | Something went wrong | The service ran into an error. Your input has been kept. | Try again |
| | FR | Analyse impossible | Une erreur est survenue | Le service a rencontré une erreur. Votre saisie est conservée. | Réessayer |
| Pas de réponse (réseau, délai) ; erreur | EN | Analysis failed | The service is not responding | The service did not respond. Your input has been kept. | Try again |
| | FR | Analyse impossible | Le service ne répond pas | Le service n'a pas répondu. Votre saisie est conservée. | Réessayer |

Pour les erreurs, heures et délais viennent de `retryAfter` (secondes), relayé par la fonction serveur du front avec le statut et le `code`. Pour un résultat partiel, l'heure vient de `quotaResetAt`. Pas de compte à rebours ; le bouton reste actif. Sans `retryAfter`, la phrase avec l'heure ou le délai est remplacée :

| Cas | English | Français |
|---|---|---|
| Quota | Try again later. | Réessayez plus tard. |
| Débit | Try again in a few minutes. | Réessayez dans quelques minutes. |
| Service occupé | Try again in a moment. | Réessayez dans quelques instants. |

### Résultat et avertissement

| Emplacement | English | Français |
|---|---|---|
| Source | Branch {branch} · commit {sha} | Branche {branch} · commit {sha} |
| Date d'analyse | Analyzed on {date} at {time} | Analyse du {date} à {time} |
| Retour | Analyze another repository | Analyser un autre dépôt |
| Onglets | Graph / List | Graphe / Liste |
| Titre de la liste | Workflows | Workflows |
| Titre de l'avertissement | Partial result | Résultat partiel |

Les compteurs sont des segments séparés par « · », avec les formes du tableau « Pluriels ». Avertissement : phrases applicables, dans cet ordre (formes au singulier quand n = 1).

| Condition | English | Français |
|---|---|---|
| `truncationCauses` contient `quota_exhausted` | The GitHub quota was reached during the analysis. | Le quota GitHub a été atteint pendant l'analyse. |
| `truncationCauses` contient une autre valeur | An analysis limit was reached. | Une limite d'analyse a été atteinte. |
| n = 1, sans troncature | 1 item could not be analyzed. If it has a node, it is marked in the graph and in the list. | 1 élément n'a pas pu être analysé. S'il a un nœud, il est signalé dans le graphe et la liste. |
| n > 1, sans troncature | {n} items could not be analyzed. Those that have a node are marked in the graph and in the list. | {n} éléments n'ont pas pu être analysés. Ceux qui ont un nœud sont signalés dans le graphe et la liste. |
| n = 1, avec troncature | 1 item was not analyzed and others may be missing. | 1 élément n'a pas été analysé et d'autres peuvent manquer. |
| n > 1, avec troncature | {n} items were not analyzed and others may be missing. | {n} éléments n'ont pas été analysés et d'autres peuvent manquer. |
| n = 0, avec troncature | Some references may be missing. | D'autres références peuvent manquer. |
| `quota_exhausted` (`quotaResetAt` toujours présent) | You can run a new analysis after {time}. | Nouvelle analyse possible après {time}. |

### Types et statuts (liste et graphe)

| Emplacement | English | Français |
|---|---|---|
| Point d'entrée | Entry point | Point d'entrée |
| Types | Reusable workflow / Action / Container image / Unknown type / Other | Workflow réutilisable / Action / Image de conteneur / Type inconnu / Autre |
| Mention courte dans un nœud | reusable | réutilisable |
| Origine | external repository / local to this repository / Local action | dépôt externe / locale au dépôt / Action locale |
| Non reconnue | Unrecognized reference | Référence non reconnue |
| Limite | Not analyzed: limit reached | Non analysé : limite atteinte |
| Cause inconnue | Not analyzed | Non analysé |
| Image | Content not analyzed: container image | Contenu non analysé : image de conteneur |
| Cycle, liste | Cycle: already shown above | Cycle : déjà présent plus haut |
| Cycle, graphe (nœud qui s'appelle) | Cycle: calls itself | Cycle : se rappelle lui-même |
| Cycle, détail | Part of a cycle | Fait partie d'un cycle |

| `reason` | Statut court EN / FR | Cause dans le détail, EN | Cause dans le détail, FR |
|---|---|---|---|
| `not_found` | Not found / Introuvable | not found (the repository does not exist or is private) | introuvable (dépôt inexistant ou privé) |
| `unreadable` | Unreadable / Illisible | the file could not be read | fichier illisible |
| `parse_error` | Unreadable / Illisible | invalid YAML | YAML invalide |
| `file_too_large` | Unreadable / Illisible | the file is too large | fichier trop volumineux |
| `invalid_reference` | Unrecognized reference / Référence non reconnue | unrecognized reference | référence non reconnue |
| `depth_limit` | Limite | maximum depth reached | profondeur maximale atteinte |
| `request_limit` | Limite | maximum number of requests reached | nombre maximal de requêtes atteint |
| `timeout` | Limite | time limit exceeded | durée maximale dépassée |
| `quota_exhausted` | Limite | GitHub quota reached | quota GitHub atteint |
| autre | Cause inconnue | unknown reason | cause inconnue |

« Limite » et « Cause inconnue » renvoient aux lignes du premier tableau. Dans le détail, la phrase est « Not analyzed: {cause}. » ou « Non analysé : {cause}. ».

### Graphe et détail

| Emplacement | English | Français |
|---|---|---|
| Zoom | Zoom in / Zoom out / Fit | Zoom + / Zoom − / Ajuster |
| Noms accessibles des flèches | Move left / Move up / Move down / Move right | Déplacer à gauche / vers le haut / vers le bas / à droite |
| Aide tactile | One finger scrolls the page. Two fingers move and zoom the graph; the buttons do the same. | Un doigt fait défiler la page. Deux doigts déplacent et zooment le graphe ; les boutons font la même chose. |
| Légende | Legend: solid line = calls (reusable workflow) · dashed line = uses (action) · thick blue outline = entry point · dashed outline = not analyzed, with the reason written out. | Légende : trait plein = appelle (workflow réutilisable) · trait pointillé = utilise (action) · contour épais bleu = point d'entrée · contour tireté = non analysé, avec la cause écrite. |
| Grand graphe, message | Only part of it fits on screen. Zoom or move the view; the list has all the content. | Seule une partie tient à l'écran. Zoomez ou déplacez le cadre ; la liste donne tout le contenu. |
| Lien vers la liste | Open the list | Ouvrir la liste |
| Détail, sans sélection (titre) | Node details | Détail du nœud |
| Détail, sans sélection | Select a node (click or Enter) to see its details. | Sélectionnez un nœud (clic ou Entrée) pour voir son détail. |
| Version | Requested version: {ref} | Version demandée : {ref} |
| Relations | Called by: {list} / Calls: {list} / none | Appelé par : {list} / Appelle : {list} / aucun |
| Liens omis | Some links may be missing. | D'autres liens peuvent manquer. |
| Lien supposé (`assumed`) | assumed | supposé |
| Liens du détail | Open on GitHub (new tab) / Show in list | Ouvrir sur GitHub (nouvel onglet) / Voir dans la liste |

### Disposition en cours

| Emplacement | English | Français |
|---|---|---|
| Titre dans le cadre | Preparing the graph… | Préparation du graphe… |
| Volume | {nodes} and {links} to place. | {nodes} et {links} à placer. |
| `{nodes}` | {n} node / {n} nodes | {n} nœud / {n} nœuds |
| `{links}` | {n} link / {n} links | {n} lien / {n} liens |
| Après 5 s | This is taking longer than expected. The list is already complete. | C'est plus long que prévu. La liste est déjà complète. |
| Lien | Show the list | Voir la liste |
| Onglet, graphe prêt pendant que la liste est ouverte | Graph · ready | Graphe · prêt |
| Échec | The graph could not be drawn. The list is complete. | Le graphe n'a pas pu être dessiné. La liste est complète. |
| Annonce de début | Preparing the graph. The list is available. | Préparation du graphe. La liste est disponible. |
| Annonce à 5 s | Still preparing the graph. The list is available. | Le graphe est toujours en préparation. La liste est disponible. |
| Annonce de fin | Graph ready. | Graphe prêt. |

### Pied de page

| Emplacement | English | Français |
|---|---|---|
| Lien vers les notices | Third-party notices (new tab) | Licences tierces (en anglais, nouvel onglet) |

### Textes accessibles, annonces et titres de document

| Emplacement | English | Français |
|---|---|---|
| Nom du graphe | Dependency graph of {repo}: {workflows}, {dependencies}. The List view has the same content. | Graphe des dépendances de {repo} : {workflows}, {dependencies}. La vue Liste présente le même contenu. |
| Nom d'un nœud, début | {type} {name}, version {ref} | {type} {name}, version {ref} |
| Nom d'un nœud, rôle | entry point / called by {n} nodes | point d'entrée / appelé par {n} nœuds |
| Nom d'un nœud, état | analyzed / not analyzed: {cause} / content not analyzed: container image | analysé / non analysé : {cause} / contenu non analysé : image de conteneur |
| Annonce de début | Analyzing {repo}. | Analyse de {repo} en cours. |
| Annonce de fin | Analysis complete: {workflows}. | Analyse terminée : {workflows}. |
| Annonce de fin, partiel | Analysis complete: {workflows}, {missing}. Partial result. | Analyse terminée : {workflows}, {missing}. Résultat partiel. |
| Annonce d'échec | Analysis failed: {title}. | L'analyse a échoué : {title}. |
| Annonce de sélection | {name} selected, {status}. | {name} sélectionné, {status}. |
| Annonce de langue | Language: English. | Langue : français. |
| Titre, accueil | Understand a repository's workflows · atelier | Comprendre les workflows d'un dépôt · atelier |
| Titre, en cours | Analyzing {repo} · atelier | Analyse de {repo} · atelier |
| Titre, résultat | {repo} · atelier | {repo} · atelier |
| Titre, partiel | {repo}, partial result · atelier | {repo}, résultat partiel · atelier |
| Titre, erreur | {title} · atelier | {title} · atelier |

Les textes propres à la bibliothèque de rendu (`ariaLabelConfig`, ADR 0007) viennent aussi de ce catalogue ou sont désactivés.

`{workflows}`, `{dependencies}` et `{missing}` désignent les segments du tableau « Pluriels ». La version est omise d'un nom accessible quand il n'y en a pas. « atelier » ne se traduit pas.

## Longueur des textes et mise en page

- Aucune largeur ni hauteur fixée sur un texte, aucune troncature : les libellés passent à la ligne, en anglais comme en français. Le français est souvent le plus long.
- **En-tête à 320 px** : nom du produit et les deux langues sur une ligne ([30](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=13-655)) ; avec un texte agrandi, le sélecteur passe sous le nom.
- **Commandes à 320 px** : les boutons de zoom et les flèches se répartissent sur la largeur et passent à la ligne si besoin, sans descendre sous 48 px.
- **Onglets, boutons** : hauteur minimale de 48 px, qui peut grandir.
- **Nœuds du graphe** : 176 px de large, hauteur selon le contenu. « Contenu non analysé : image de conteneur » et « Not analyzed: limit reached » tiennent sur deux lignes ou plus. La mise en page utilise la hauteur réelle de chaque nœud ; elle est donc recalculée au changement de langue, en gardant le zoom et en recentrant le nœud sélectionné ou focalisé. La disposition peut différer d'une langue à l'autre.
- **Détail** : les phrases de cause passent à la ligne ; le panneau de 324 px défile si besoin.

## Accessibilité (WCAG 2.2 AA)

- Langue de la page et des passages (3.1.1, 3.1.2) : voir « Langues ». Les annonces et noms accessibles sont traduits comme le reste.

- Contrastes calculés sur les jetons, dans les deux thèmes : texte d'au moins 5,9:1 ; bord des contrôles d'au moins 4,2:1. `--color-border` est réservé au décor.
- Focus visible : anneau `--color-ring` de 2 px, décalé de 2 px, sur tout élément interactif (boutons, champ, liens, `summary`).
- Cibles : 48 px pour les boutons et le champ ; au moins 24 px de haut pour les liens et `summary`.
- Champ : libellé visible, aide et erreur reliées par `aria-describedby`, `aria-invalid` en erreur. Le focus revient au champ après une erreur de format.
- Annonces : une région `role="status"` présente dès le chargement de la page annonce le début et la fin de l'analyse (avec `summary.workflows` et `summary.missing`, jamais le nombre de problèmes de `issues`).
- Après la réponse, le focus va au titre `h1` du nouvel état (`tabindex="-1"`). Le titre du document suit l'état.
- L'information ne repose jamais sur la couleur seule : chaque statut est écrit.
- Structure : `header`, `main`, un `h1`, `h2` « Workflows », listes imbriquées. Bascule Graphe / Liste en onglets (`tablist`, flèches gauche et droite, Début et Fin), panneau actif seul dans l'arbre d'accessibilité.
- Le graphe : voir « Clavier » et « Alternative textuelle ». Statuts, types et points d'entrée sont écrits, jamais portés par la couleur ou le style de trait seuls.
- Reflux à 320 px sans défilement horizontal.

## Scénarios de tests UI

1. URL vide, mal formée ou d'un autre hébergeur : erreur sur le champ, aucun appel, adresse inchangée.
2. Envoi par Entrée : adresse `/analyse?repo=owner/repo`, état « en cours », un seul appel.
3. Annuler : retour à la saisie, URL conservée, réponse tardive ignorée.
4. Chaque ligne d'erreur du tableau « Textes » (avec et sans `retryAfter` quand il s'applique ; réponse `500` et absence de réponse distinguées) : bon texte, URL conservée, focus sur le titre, aucune relance automatique.
5. Succès : un groupe par workflow, dépendances transitives imbriquées, `@ref` affiché.
6. Partiel : références introuvable, illisible, non reconnue et limite atteinte ; avertissement et compte exacts. Quota en cours d'analyse. Troncature sans référence en échec (pas de « 0 élément ») ; workflows et dépendances omis comptés dans `{n}` ; heure de reprise de `quotaResetAt`.
7. Cycle : mention affichée, branche non redéveloppée, aucun avertissement si c'est le seul fait notable.
8. Image de conteneur : statut neutre, résultat non partiel. `unknown` et `kind` inconnu : rendu prévu au tableau des types.
9. Compteurs : une dépendance partagée compte une fois ; `@v4` et `@v5` comptent deux fois ; un point d'entrée appelé n'est pas une dépendance.
10. Ouverture directe et rechargement : un appel. Rendu serveur seul et préchargement : aucun appel.
11. `/analyse` sans `repo` ou avec une valeur invalide : écran « Adresse invalide », aucun appel.
12. Retour arrière pendant et après l'analyse, puis avant : champ prérempli, pas de second appel pour un résultat reçu.
13. Parcours complet au clavier, repli d'un groupe compris.
14. Vue par défaut : Graphe à 1280 px et à 360 px ; bascule en un geste vers la Liste, choix conservé dans la visite, aucun repli automatique.
15. Graphe : un nœud par entrée de `nodes` ; points d'entrée, non analysés (avec cause) et images distingués sans couleur ; légende visible.
16. Graphe, résultat partiel : avertissement, nœuds non analysés visibles ; éléments omis absents du graphe mais comptés dans l'avertissement.
17. Clavier : une étape de Tab pour entrer et une pour sortir, flèches parent, enfant et frères, Entrée sélectionne, Échap ferme le détail, focus jamais perdu ni masqué.
18. Sélection : détail correct (type, version, cause, « Appelé par », « Appelle »), annonce vocale, « Voir dans la liste » place le focus sur le bon élément.
19. Alternative textuelle : `aria-label` du graphe et des nœuds ; liens décoratifs ; la liste donne les mêmes nœuds et statuts.
20. Cycle : lien affiché, mention dans le détail, résultat non partiel.
21. Petit écran : un doigt fait défiler la page, deux doigts déplacent ; Zoom +, −, Ajuster et les quatre flèches fonctionnent sans glisser ; cibles de 48 px ; zoom limité à 0,4.
22. 300 nœuds et 1 000 liens sur petit écran : tous les nœuds rendus, bandeau « Grand graphe », saisie et onglets réactifs pendant le calcul, fluidité du déplacement.
23. Liens omis (`summary.omitted.edges` > 0) : le détail signale que d'autres liens peuvent manquer.
24. Langue par défaut : `de` donne l'anglais, `de, fr, en` le français, `en-GB, fr` l'anglais ; premier rendu dans la bonne langue, `<html lang>` cohérent.
25. Sélecteur : bascule sans nouvel appel, saisie, onglet et sélection conservés, focus sur le sélecteur, annonce, titre mis à jour, choix retenu à la visite suivante.
26. Pluriels dans les deux langues avec 0, 1 et 2 ; nombres, dates et heures au format attendu.
27. Aucun texte non traduit, noms accessibles et annonces compris ; aucun message du serveur affiché.
28. 320 px dans les deux langues : pas de défilement horizontal ni de troncature ; nœuds sans chevauchement après changement de langue.
29. Disposition en cours : rien avant 300 ms ; indicateur puis message à 5 s, annonces une fois chacune ; « Voir la liste » ouvre la liste ; aucune bascule automatique.
30. Graphe prêt : focus et défilement inchangés, que l'on soit sur le graphe, sur le lien ou sur la liste ; onglet « Graphe · prêt » dans ce dernier cas. Échec du calcul : message et lien.
31. « Ajuster » et premier affichage avec 40 points d'entrée : au moins un point d'entrée entier, en haut à gauche, zoom 0,6.
32. Tab : nœud, attribution, commandes ; aucune information du cadre accessible seulement au curseur virtuel.
33. Pied de page : lien vers les notices présent sur chaque écran, traduit, atteint au clavier ; le fichier servi s'ouvre.

## Besoins de données

Confrontés au contrat `docs/api/openapi.yaml` version 0.6.0 (PR #29, qui retire `Issue.message` ; l'écran ne le lisait pas) :

- Graphe : `nodes` (`id`, `kind`, `name`, `namespace`, `path`, `url`, `version`, `entrypoint`, `status`, `reason`) et `edges` (`from`, `to`, `kind`, `assumed`). Aucune position ni profondeur : mise en page côté client. `edges[].occurrences` n'est pas utilisé ici (#9).
- Statut et cause d'un nœud : `status` et `reason` ; les images sont `not_analyzed` avec `reason: not_followed`.
- Résultat partiel : `truncated` ou `summary.missing` non nul. Quota : `truncationCauses` contient `quota_exhausted`, et `quotaResetAt` est alors présent ; autre limite : `truncationCauses` contient une autre valeur. Le front ne lit pas `issues`.
- Compteurs : `summary.workflows`, `dependencies`, `missing`, `omitted.entrypoints`, `omitted.dependencies`, `omitted.edges`.
- Dépôt : `source.name`, `source.branch`, `source.revision`, `generatedAt`.
- Erreurs : statut, `Problem.code` (dont `unsupported_host`, `internal_error`) et `retryAfter` relayés par la fonction serveur du front (ADR 0005) ; l'absence de réponse du back est distincte.
- Ordre : `nodes` en largeur et `edges` triés, garantis (contrat 0.5.0, [ADR 0003](https://github.com/sbailleul/atelier/blob/main/docs/adr/0003-modele-de-graphe.md)) ; le front ne calcule que le frère précédent ou suivant.
- Cache de 5 minutes sans décompte de débit ; analyse non interrompue par « Annuler » : décrits dans le contrat et l'ADR 0005, rien à demander.

## Décisions prises et point ouvert

Appliquées ici ([cadrage](../product/cadrage.md)) : URL complète seulement, branche par défaut, dépendances uniques, graphe partiel au quota, 10 analyses par heure (rafale de 3), dépôt dans l'adresse, thème selon le système. Précisions de l'utilisateur : texte du débit sans « 10 par heure », jeton consommé par toute analyse admise, annulation côté client seulement, pas de relance automatique ni de compte à rebours.

Ouvert : le nom du produit (« atelier » est provisoire).

Décision de l'utilisateur : le résultat s'affiche d'abord en graphe sur toutes les largeurs, la liste étant l'équivalent accessible à un toucher.

## Non vérifié

- Écrans 31 et 32 (disposition en cours) : relus par capture seulement, en français ; seuils de 300 ms et 5 s choisis sans test ; états « Graphe · prêt » et échec décrits mais non maquettés.
- Pied de page des licences : proposition non maquettée ; les obligations viennent de la lecture de l'ADR 0007, pas d'un avis juridique.

- Langues : textes anglais non relus par un anglophone ; aucun test avec un lecteur d'écran ni changement de langue réel ; formats de dates et de nombres donnés d'après l'usage, à vérifier à l'implémentation ; seuls les écrans 29 et 30 sont maquettés en anglais ; longueurs non mesurées au-delà de ces deux écrans.

- Aucun test avec des utilisateurs, un lecteur d'écran, au clavier ou en zoom : rien n'est implémenté.
- Reflux à 320 px et zoom à 200 % non maquettés.
- Pas de variante de focus pour les liens, `summary` et « Annuler ». Les maquettes ont été relues par capture seulement.
- Aucune bibliothèque Figma existante recherchée : composants et variables sont locaux au nouveau fichier.
- Les données des écrans sont fictives.
- Écrans 24 à 28 (graphe) : relus par capture seulement ; l'écran 28 est une illustration (nœuds à l'échelle approximative, sans texte) ; la lisibilité du graphe à 360 px n'est démontrée par aucun prototype ; conflit défilement/déplacement non testé sur appareil ; mise en page des nœuds dessinée à la main, pas issue d'un algorithme ; graphe de 7 nœuds (les mesures à 300 viennent de l'essai, pas de la maquette) ; pas de version sombre ; pas de maquette de la minicarte ni du plein écran ; clavier et lecteur d'écran décrits mais non testés.
- Écrans 15 à 23 : relus par capture seulement ; pas de version sombre ni, hors 16, de version desktop. Les écrans ne montrent pas l'adresse du navigateur ; aucun prototype entre écrans.
