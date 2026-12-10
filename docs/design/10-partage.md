# Passation : partager un instantané du graphe par un lien (#10)

Complète la [passation de l'analyse](8-analyse-depot.md), la [passation de la recherche](9-recherche.md) et la [passation des limitations](49-limitations.md). Fichier Figma : <https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO>

Accordé avec le contrat `docs/api/openapi.yaml` 0.8.0 et l'ADR 0009 (instantanés partageables, statut « proposé »), livrés à part. Voir aussi l'[ADR 0006](../adr/0006-preparer-les-instantanes.md).

## Correspondance avec le contrat 0.8.0

| État de ce document | Contrat |
|---|---|
| Pas de bloc de partage | réponse d'analyse **sans** `analysisId` (partage non configuré, ou document de plus de 2 Mio) |
| `idle` | `analysisId` présent |
| `ready` | `POST /api/snapshots` : `201`, ou `200` (lien déjà créé pour cette analyse) ; même rendu |
| `stale` | `404 analysis_expired` (environ une heure, éviction ou redémarrage) |
| `limited` | `429 rate_limited` avec `Retry-After` (10 liens par heure, rafale de 3, compteur distinct des analyses) |
| `full` | `503 snapshot_storage_full`, sans `Retry-After` |
| `error` | `500 internal_error`, `400 invalid_request`, code inconnu, pas de réponse |
| Instantané affiché | `GET /api/snapshots/{id}` : `200` |
| Introuvable (écran 49) | `404 snapshot_not_found` (inconnu, expiré ou retiré) ; identifiant hors `^[0-9a-f]{32}$`, sans appel |
| Échec de chargement (écran 50) | `500`, code inconnu, pas de réponse |
| Date de l'analyse | `graph.generatedAt` (pas `createdAt`) |
| Échéance affichée | `expiresAt` |

`copied` et `copyFailed` sont propres au navigateur.

**Périmètre** : créer un lien depuis un résultat, le copier, afficher l'instantané. Pas de compte, pas de modification, pas de suppression, pas de liste de ses liens, pas de boutons de réseaux sociaux ni de feuille de partage du système, pas de langue ni de vue (graphe ou liste) dans le lien.

## Écrans

Mobile 360 px d'abord. Données fictives.

| Écran | Lien |
|---|---|
| 45 Résultat, avant création | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-933) |
| 46 Lien créé | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-989) |
| 47 Instantané | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1052) |
| 48 Instantané partiel, quota figé | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1109) |
| 49 Instantané introuvable ou expiré | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1162) |
| 50 Instantané indisponible (échec de chargement) | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1177) |
| 51 Chargement de l'instantané | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1192) |
| 52 Lien créé, en anglais | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1208) |
| 53 Instantané, en anglais | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1255) |
| 54 Instantané | [desktop](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1312) |

Le graphe, la légende et les commandes de ces écrans sont repris d'écrans antérieurs : seuls le bloc de partage, l'encadré « Instantané » et les écrans 49 à 51 font foi.

## Parcours

1. Sur un résultat (`/analyse?repo=…`), le visiteur active « Créer un lien de partage ». La phrase sous le bouton dit d'avance qui pourra voir le résultat. Pas de boîte de dialogue ni de seconde confirmation.
2. Le bloc affiche le lien, « Copier le lien » et les conditions d'accès. Aucune copie automatique : après un appel au serveur, des navigateurs la refusent.
3. Le destinataire ouvre le lien : même résultat figé, graphe par défaut, dans sa langue, sans compte.
4. Il explore, ou lance « Analyser l'état actuel de ce dépôt », qui mène à `/analyse?repo=<owner>/<repo>`.

L'adresse `/analyse?repo=` n'est pas un instantané : rien ne la présente comme un lien à partager.

## Bloc de partage

Sur la page de résultat seulement, succès ou partiel, **après** « Analyser un autre dépôt » et l'avertissement « Résultat partiel », avant la recherche. Dans la colonne de 720 px. Il est hors des onglets : changer de vue ou de langue conserve son état. Aucun bloc sur les écrans d'attente et d'erreur (aucun workflow compris).

Composant Figma [`ShareLink`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-91) :

| Variante | Situation | Contenu |
|---|---|---|
| [`idle`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-27) | vide : aucun lien | bouton secondaire, phrase d'accès. Résultat partiel : seconde phrase « Le lien montrera ce résultat partiel tel quel. » |
| [`creating`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-31) | création en cours | même bouton, « Création du lien… », `aria-disabled="true"` (pas `disabled` : le focus reste) ; un seul appel à la fois |
| [`ready`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-35) | lien obtenu, nouveau ou existant | titre, champ en lecture seule, « Copier le lien », conditions, « Ouvrir l'instantané » |
| [`copied`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-46) | copie réussie | « Lien copié. » sous le bouton, qui garde son libellé |
| [`copyFailed`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-58) | presse-papiers absent ou refusé | message ; le champ reçoit le focus et son contenu est sélectionné |
| [`error`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-71) | échec de création, réseau compris | `Alert` erreur, « Réessayer » |
| [`limited`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-78) | limite de création atteinte | `Alert` avertissement avec l'heure de reprise, « Réessayer » actif, sans compte à rebours |
| [`stale`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-85) | le serveur n'a plus le résultat à enregistrer | `Alert` information, « Relancer l'analyse » : nouvel appel pour le même dépôt, écran « Analyse en cours » |
| [`full`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=35-36) | plus de place pour de nouveaux liens | `Alert` avertissement sans heure ni délai, « Réessayer » |

- Aucune relance automatique.
- L'état est local au bloc : quitter la page puis revenir le remet à `idle`. Une nouvelle analyse aussi. Une analyse ne donne qu'un lien : le redemander rend le même, sans compter dans la limite.
- « Relancer l'analyse » remplace le résultat affiché. Le nouveau peut différer, la relance compte dans la limite d'analyses, et elle peut finir sur un écran d'erreur : le texte annonce les deux premiers points avant le geste.
- Le champ est un `<input type="text" readonly>` avec libellé visible ; son contenu est sélectionné quand il reçoit le focus. Un lien long défile dans le champ, jamais la page.
- Le lien est absolu (origine de la page comprise) et ne porte ni langue ni vue.
- « Ouvrir l'instantané » ouvre un nouvel onglet, pour garder le résultat.
- Sans `analysisId`, le bloc n'est pas affiché, sans message.

## Page d'un instantané

Adresse : `/s/<id>`, 32 caractères hexadécimaux. L'instantané est demandé par le navigateur après le chargement de la page, jamais au rendu serveur ni dans un `loader` : le rendu serveur montre l'état « Chargement ».

### États

| État | Rendu | Titre du document |
|---|---|---|
| Chargement | écran 51 : titre, barre indéterminée, blocs décoratifs ; pas d'« Annuler » | Chargement de l'instantané |
| Succès | la page de résultat, avec les différences ci-dessous | {repo}, instantané |
| Succès partiel | idem, avec l'avertissement figé | {repo}, instantané partiel |
| Introuvable ou expiré (un seul écran, y compris pour une adresse mal formée) | écran 49, lien vers `/`. Aucun nom de dépôt | Instantané introuvable |
| Échec de chargement | écran 50, « Réessayer » à la même adresse | Instantané indisponible |
| Vide | sans objet : un instantané contient toujours un résultat | |

### Différences avec la page de résultat

- La ligne « Analyse du {date} à {heure} » est remplacée par un encadré `Alert` information « Instantané » : date de l'analyse (date et heure locales du visiteur), caractère figé, accès par le lien, échéance. Il suit la branche, le commit et les compteurs.
- Sous l'encadré, « Analyser l'état actuel de ce dépôt » : un lien à l'apparence de bouton secondaire vers `/analyse?repo=…`. Il ne réutilise pas un résultat déjà reçu dans la visite (même effet qu'un envoi du formulaire).
- « Analyser un autre dépôt » reste.
- Pas de bloc `ShareLink` : l'adresse de la page est le lien.
- Recherche, onglets, graphe, liste et détail sont identiques. La vue n'est pas portée par le lien : graphe par défaut, ou la vue choisie dans la visite.
- **Quota** : « Nouvelle analyse possible après {time}. » est **retirée**, sans remplacement, même si `quotaResetAt` est présent. La ligne « Quota GitHub atteint » de l'avertissement reste.
- La page porte `noindex` et `referrer: no-referrer` ; ses liens externes portent `rel="noreferrer"`.
- Elle ne lance aucune analyse sans un geste du visiteur.
- Un instantané ancien peut porter des valeurs retirées depuis ou manquer de champs ajoutés : il s'affiche quand même, avec les textes génériques existants.

## Textes

Aucune durée de conservation n'est écrite dans les textes : seul `{expiry}`, la date de `expiresAt` (date moyenne, fuseau du visiteur, comme les autres dates), est affiché. `{repo}` n'est pas traduit.

### Bloc de partage

| Emplacement | Français | English |
|---|---|---|
| Bouton | Créer un lien de partage | Create share link |
| Phrase d'accès | Toute personne qui aura le lien pourra voir ce résultat, sans compte. | Anyone with the link will be able to view this result, without an account. |
| Phrase, résultat partiel | Le lien montrera ce résultat partiel tel quel. | The link will show this partial result as it is. |
| En cours | Création du lien… | Creating link… |
| Titre, lien obtenu | Lien prêt | Link ready |
| Libellé du champ | Lien de partage | Share link |
| Copier | Copier le lien | Copy link |
| Copie réussie | Lien copié. | Link copied. |
| Copie impossible | Copie impossible. Le lien est sélectionné : copiez-le à la main. | Could not copy. The link is selected: copy it manually. |
| Conditions | Toute personne qui a ce lien peut voir ce résultat, sans compte. Vous ne pouvez ni le modifier ni le supprimer. | Anyone with this link can view this result, without an account. You cannot edit or delete it. |
| Conservation | Disponible au moins jusqu'au {expiry}. Chaque consultation prolonge cette durée. | Available until at least {expiry}. Each view extends this period. |
| Ouvrir | Ouvrir l'instantané (nouvel onglet) | Open snapshot (new tab) |
| Échec, titre | Le lien n'a pas été créé | The link was not created |
| Échec, message | Réessayez dans quelques instants. Le résultat reste affiché. | Try again in a moment. The result is still displayed. |
| Limite, titre | Limite de liens atteinte | Link limit reached |
| Limite, message | Vous pourrez créer un lien après {time} (heure locale). | You can create a link after {time} (local time). |
| Limite, sans heure | Réessayez dans quelques minutes. | Try again in a few minutes. |
| Résultat expiré, titre | Ce résultat ne peut plus être partagé | This result can no longer be shared |
| Résultat expiré, message | Le service ne le garde qu'un temps limité. Relancez l'analyse, puis créez le lien : le résultat peut différer, et la relance compte dans la limite d'analyses. | The service only keeps it for a limited time. Run the analysis again, then create the link: the result may differ, and the new run counts toward the analysis limit. |
| Stockage plein, titre | Aucun nouveau lien pour le moment | No new links for now |
| Stockage plein, message | Le service n'a plus de place pour de nouveaux liens. Les liens existants fonctionnent toujours. | The service has no room for new links. Existing links still work. |
| Boutons | Réessayer / Relancer l'analyse | Try again / Run analysis again |

### Page d'un instantané

| Emplacement | Français | English |
|---|---|---|
| Encadré, titre | Instantané | Snapshot |
| Encadré, message | Analyse du {date} à {time}. Ce résultat est figé : le dépôt a pu changer depuis. Toute personne qui a ce lien peut le voir. Disponible au moins jusqu'au {expiry}. | Analyzed on {date} at {time}. This result is frozen: the repository may have changed since. Anyone with this link can view it. Available until at least {expiry}. |
| Action | Analyser l'état actuel de ce dépôt | Analyze this repository now |
| Chargement, titre | Chargement de l'instantané | Loading snapshot |
| Chargement, message | Lecture de l'instantané… | Reading the snapshot… |
| Sans JavaScript | JavaScript est nécessaire pour afficher un instantané. | JavaScript is required to display a snapshot. |
| Introuvable, titre | Instantané introuvable | Snapshot not found |
| Introuvable, intertitre | Ce lien ne mène à aucun instantané | This link does not lead to a snapshot |
| Introuvable, message | Il est incomplet, il a expiré faute de consultation, ou il a été retiré. Vérifiez que l'adresse est entière. | It is incomplete, it expired because it was not viewed, or it was removed. Check that you have the whole address. |
| Introuvable, action | Analyser un dépôt | Analyze a repository |
| Échec, titre | Instantané indisponible | Snapshot unavailable |
| Échec, intertitre | Impossible d'afficher l'instantané | Could not display the snapshot |
| Échec, message | Le service n'a pas répondu comme prévu. Le lien reste le même : réessayez dans quelques instants. | The service did not respond as expected. The link is unchanged: try again in a moment. |
| Échec, action | Réessayer | Try again |
| Titres du document | {repo}, instantané · atelier / {repo}, instantané partiel · atelier | {repo}, snapshot · atelier / {repo}, partial snapshot · atelier |

### Annonces (région `role="status"`)

| Moment | Français | English |
|---|---|---|
| Début de création | Création du lien en cours. | Creating the link. |
| Lien obtenu | Lien prêt. | Link ready. |
| Copie réussie | Lien copié. | Link copied. |
| Copie impossible, échec, limite, résultat expiré, stockage plein | le message ou le titre affiché | the displayed message or title |
| Instantané affiché | Instantané affiché : {workflows}. (ajouter « Résultat partiel. ») | Snapshot displayed: {workflows}. (add "Partial result.") |

## Accessibilité (WCAG 2.2 AA)

- Focus : à la réussite, le bouton de création disparaît ; le focus passe à « Copier le lien », seulement s'il était encore sur ce bouton. En échec, limite, résultat expiré et stockage plein, le bouton reste le même élément et garde le focus. En copie impossible, le focus va au champ.
- Après le chargement d'un instantané ou son échec, le focus va au `h1`, comme pour une analyse.
- Messages d'état annoncés sans déplacer le focus (4.1.3) ; chaque nouvelle copie est annoncée.
- « Lien prêt » est un `h2`. Le champ est décrit (`aria-describedby`) par les conditions et la conservation.
- Cibles : boutons et champ de 48 px ; liens de 24 px de haut au moins. Texte du champ à 16 px.
- Rien ne repose sur la couleur seule. Reflux à 320 px sans défilement horizontal de la page.
- Pas de message qui disparaît seul, pas d'info-bulle.

## Jetons et composants

Aucun nouveau jeton. `ShareLink` réutilise `Alert`, `Button` (primaire) et le bouton secondaire du code (`SECONDARY_BUTTON`). Carte du lien créé : `--color-card`, bord `--color-border`, `--radius-lg`.

## Pour une petite PR (front)

1. Un composant pour le bloc de partage, inséré dans `result-page.tsx`.
2. Une route pour l'instantané, qui réutilise `ResultPage` (une propriété pour l'encadré, l'action et l'absence de partage) et le gabarit d'attente.
3. `PartialWarning` : pas d'heure de reprise sur un instantané.
4. Textes dans `fr.ts` et `en.ts`.

## Scénarios de tests UI

1. Résultat : bloc présent après un succès et un partiel (avec sa seconde phrase), absent en attente et en erreur.
2. Création lente puis réussie : un seul appel malgré deux activations, focus sur « Copier le lien », annonce.
3. Copie réussie : le presse-papiers contient le lien absolu, sans langue ni vue. Copie refusée : champ focalisé et sélectionné, message.
4. Échec, limite avec et sans heure, résultat expiré, stockage plein (aucune heure) : textes, focus conservé, aucune relance automatique ; « Relancer l'analyse » fait un appel. Sans `analysisId` : aucun bloc. Réponses `200` et `201` : même rendu.
5. Changement d'onglet et de langue : le lien créé reste.
6. Instantané : mêmes nœuds et liens, graphe par défaut, dans la langue du visiteur, avec la date ; aucun appel d'analyse.
7. « Analyser l'état actuel » mène à `/analyse?repo=` et lance un appel, même après une analyse du même dépôt dans la visite.
8. Instantané partiel au quota, avec `quotaResetAt` : aucune heure de reprise, jamais « Nouvelle analyse possible ». Instantané ancien avec une valeur inconnue : affiché.
9. Introuvable, expiré, adresse mal formée (aucun appel) : écran 49. Service muet : écran 50, puis « Réessayer » réussit. Rendu serveur de `/s/<id>` : aucun appel.
10. `noindex`, `no-referrer` et `rel="noreferrer"` présents ; l'échéance vient de `expiresAt` ; 320 px en français et en anglais sans défilement horizontal ; parcours complet au clavier.

## Questions pour l'utilisateur

Ce sont les points « à valider » de l'ADR 0009.

1. Durée de conservation : 90 jours après la dernière consultation (proposition) ? Les textes ne la citent pas ; une échéance fixe changerait « Chaque consultation prolonge cette durée » et « faute de consultation ».
2. Aucune suppression par le créateur en V1, retrait par l'exploitant seulement : d'accord ? Par quelle voie privée le demander ? L'interface n'en indique aucune aujourd'hui.
3. Un instantané d'un dépôt devenu privé reste lisible : acceptable ?

## Réserve

« Disponible au moins jusqu'au {expiry} » ne vaut pas en cas de retrait par l'exploitant ou de réduction de la durée configurée (suppression immédiate, ADR 0009).

## Non vérifié

- Maquettes relues par capture seulement ; pas de version sombre ; en anglais, seuls 52 et 53.
- Variantes `creating`, `copied`, `copyFailed`, `error`, `limited`, `stale`, `full` montrées dans le composant, pas dans un écran. La phrase du résultat partiel avant création n'est pas maquettée.
- Aucun essai sur appareil réel (presse-papiers, sélection dans un champ en lecture seule sur iOS), ni avec un lecteur d'écran ou des utilisateurs. Textes anglais non relus par un anglophone.
- La hauteur ajoutée au-dessus du graphe à 360 px n'est pas mesurée dans l'application.
