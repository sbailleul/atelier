# Passation : partager un instantané du graphe par un lien (#10)

Complète la [passation de l'analyse](8-analyse-depot.md), la [passation de la recherche](9-recherche.md) et la [passation des limitations](49-limitations.md). Fichier Figma : <https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO>

Accordé avec le contrat `docs/api/openapi.yaml` 0.8.0 et l'ADR 0009 (instantanés partageables, accepté), livrés à part. Voir aussi l'[ADR 0006](../adr/0006-preparer-les-instantanes.md).

## Correspondance avec le contrat 0.8.0

| État de ce document | Contrat |
|---|---|
| Pas de bouton « Partager » | réponse d'analyse **sans** `analysisId` (partage non configuré, ou document de plus de 2 Mio) |
| `idle` | `analysisId` présent |
| `ready` | `POST /api/snapshots` : `201`, ou `200` (lien déjà créé pour cette analyse) ; même rendu |
| `stale` | `404 analysis_expired` |
| `limited` | `429 rate_limited` à la création, avec `Retry-After` (peut valoir des heures) |
| `full` | `503 snapshot_storage_full`, sans `Retry-After` |
| `error` | `500 internal_error`, `400 invalid_request`, code inconnu, pas de réponse |
| Instantané affiché | `GET /api/snapshots/{id}` : `200` |
| Introuvable (écran 49) | `404 snapshot_not_found` (inconnu, expiré, retiré ou dépôt plus public) ; identifiant hors `^[0-9a-f]{32}$`, sans appel |
| Non vérifiable (écran 55) | `503 snapshot_unavailable`, avec `Retry-After` |
| Limite de consultation (écran 56) | `429 rate_limited` à la lecture, avec `Retry-After` |
| Échec de chargement (écran 50) | `500`, code inconnu, pas de réponse après 30 s |
| Date de l'analyse | `graph.generatedAt` (pas `createdAt`) |
| Échéance affichée | `expiresAt` |

`copied` et `copyFailed` sont propres au navigateur.

**Périmètre** : créer un lien depuis un résultat, le copier, afficher l'instantané, demander son retrait. Pas de compte, pas de modification, pas de suppression par le créateur, pas de liste de ses liens, pas de boutons de réseaux sociaux ni de feuille de partage du système, pas de langue ni de vue (graphe ou liste) dans le lien.

## Écrans

Mobile 360 px d'abord. Données et adresses fictives.

| Écran | Lien |
|---|---|
| 45 Résultat, partage replié (défaut) | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-933) |
| 57 Panneau ouvert, avant création | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=36-1150) |
| 46 Lien prêt | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-989) |
| 52 Lien prêt, en anglais | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1208) |
| 47 Instantané | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1052) |
| 48 Instantané partiel | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1109) |
| 53 Instantané, en anglais | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1255) |
| 54 Instantané | [desktop](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1312) |
| 51 Chargement | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1192) |
| 49 Introuvable | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1162) |
| 55 Non vérifiable pour le moment | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=36-1244) |
| 56 Limite de consultation atteinte | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=36-1256) |
| 50 Échec de chargement | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-1177) |

Le graphe, la légende et les commandes des écrans 45 à 48, 52 à 54 et 57 sont repris d'écrans antérieurs et ne font pas foi.

## Parcours

1. Sur un résultat (`/analyse?repo=…`), le visiteur ouvre « Partager ». Le panneau dit les conditions avant toute création.
2. « Créer le lien » : le panneau affiche le lien et « Copier le lien ». Aucune copie automatique : après un appel au serveur, des navigateurs la refusent. Pas de boîte de dialogue ni de seconde confirmation.
3. Le destinataire ouvre le lien : même résultat figé, graphe par défaut, dans sa langue, sans compte.
4. Il explore, lance « Analyser l'état actuel de ce dépôt », ou demande le retrait.

L'adresse `/analyse?repo=` n'est pas un instantané : rien ne la présente comme un lien à partager.

## Partage depuis un résultat

### Bouton « Partager »

Sur la page de résultat seulement, succès ou partiel. Il est **sur la ligne de « Analyser un autre dépôt »** (`flex-wrap`, il passe dessous si la place manque) : environ 30 px de hauteur ajoutée à 360 px. Composant [`ShareToggle`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=36-103).

- `<button aria-expanded aria-controls>` avec le chevron existant, 48 px, comme le repli de la recherche. Même comportement à toutes les largeurs, replié par défaut.
- Le panneau s'ouvre juste sous la ligne, avant l'avertissement « Résultat partiel ». Ouvrir ne déplace pas le focus. Replier ne perd rien.
- Hors des onglets : changer de vue ou de langue conserve l'état.
- Absent sans `analysisId` (sans message), et sur les écrans d'attente et d'erreur.

### Panneau

Composant [`ShareLink`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-91). Les conditions précèdent le bouton dans `idle`, `creating`, `error`, `limited` et `full`.

| Variante | Situation | Contenu |
|---|---|---|
| [`idle`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-27) | vide : aucun lien | conditions, « Créer le lien ». Résultat partiel : seconde phrase après les conditions |
| [`creating`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-31) | création en cours | même bouton, « Création du lien… », `aria-disabled="true"` (pas `disabled` : le focus reste) ; un seul appel à la fois |
| [`ready`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-35) | lien obtenu | champ en lecture seule, « Copier le lien », rappel des conditions avec l'échéance, « Ouvrir l'instantané » ; pas de titre |
| [`copied`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-46) | copie réussie | « Lien copié. » sous le bouton, qui garde son libellé |
| [`copyFailed`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-58) | presse-papiers absent ou refusé | message ; le champ reçoit le focus et son contenu est sélectionné |
| [`error`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-71) | échec de création | `Alert` erreur, « Réessayer » |
| [`limited`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-78) | limite de création atteinte | `Alert` avertissement avec l'heure de reprise, précédée de la date si ce n'est pas aujourd'hui ; « Réessayer » actif, sans compte à rebours |
| [`stale`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=34-85) | le serveur n'a plus le résultat | `Alert` information, « Relancer l'analyse » : nouvel appel pour le même dépôt, écran « Analyse en cours » |
| [`full`](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=35-36) | plus de place pour de nouveaux liens | `Alert` avertissement sans heure, « Réessayer » |

- Aucune relance automatique.
- L'état est local : quitter la page puis revenir, ou relancer une analyse, revient à `idle`. Redemander le lien d'une même analyse rend le même, avec la même échéance, sans compter dans la limite.
- « Relancer l'analyse » remplace le résultat affiché. Le nouveau peut différer, la relance compte dans la limite d'analyses, et elle peut finir sur un écran d'erreur.
- Champ : `<input type="text" readonly>` avec libellé visible, contenu sélectionné à la prise de focus. Un lien long défile dans le champ, jamais la page.
- Le lien est absolu (origine de la page comprise), sans langue ni vue.
- « Ouvrir l'instantané » ouvre un nouvel onglet, pour garder le résultat.

## Page d'un instantané

Adresse : `/s/<id>`. L'instantané est demandé par le navigateur après le chargement de la page, jamais au rendu serveur ni dans un `loader` : le rendu serveur montre l'état « Chargement ». Il est **redemandé à chaque ouverture** de la page, retour arrière compris : aucun cache de visite. Un changement de langue ne le redemande pas.

### États

| État | Rendu | Titre du document |
|---|---|---|
| Chargement | écran 51 : message annonçant jusqu'à 30 s, barre indéterminée, blocs décoratifs ; pas d'« Annuler » | Chargement de l'instantané |
| Succès | la page de résultat, avec les différences ci-dessous | {repo}, instantané |
| Succès partiel | idem, avec l'avertissement | {repo}, instantané partiel |
| Introuvable | écran 49, un seul message quelle que soit la raison ; lien vers `/` ; aucun nom de dépôt | Instantané introuvable |
| Non vérifiable | écran 55, heure de reprise, « Réessayer » à la même adresse | Instantané indisponible |
| Limite de consultation | écran 56, heure de reprise, « Réessayer » | Limite de consultation atteinte |
| Échec de chargement | écran 50, « Réessayer » | Instantané indisponible |
| Vide | sans objet : un instantané contient toujours un résultat | |

« Réessayer » reste actif avant l'heure indiquée et repasse par « Chargement ». Pas de relance automatique ni de compte à rebours. L'heure suit la règle des analyses (date devant si ce n'est pas aujourd'hui).

### Différences avec la page de résultat

- La ligne « Analyse du {date} à {heure} » est remplacée par un encadré `Alert` information « Instantané » : date de l'analyse, caractère figé, accès par le lien, échéance. Il suit la branche, le commit et les compteurs.
- Sous l'encadré, « Analyser l'état actuel de ce dépôt » : un lien à l'apparence de bouton secondaire vers `/analyse?repo=…`. Il ne réutilise pas un résultat déjà reçu dans la visite (même effet qu'un envoi du formulaire).
- « Analyser un autre dépôt » reste.
- Pas de bouton « Partager » : l'adresse de la page est le lien.
- Recherche, onglets, graphe, liste et détail sont identiques. Graphe par défaut, ou la vue choisie dans la visite.
- « Nouvelle analyse possible après {time}. » est **retirée**, même si `quotaResetAt` est présent. La ligne « Quota GitHub atteint » reste.
- En fin de `main`, après les vues : le **contact de retrait** (ci-dessous).
- La page porte `noindex` et `referrer: no-referrer` ; ses liens externes portent `rel="noreferrer"`.
- Elle ne lance aucune analyse sans un geste du visiteur.
- Un instantané ancien peut porter des valeurs retirées depuis ou manquer de champs ajoutés : il s'affiche quand même, avec les textes génériques existants.

### Contact de retrait

Lien `mailto:` dont le texte contient l'adresse, pour qu'on puisse la recopier sans logiciel de messagerie. L'objet est prérempli, et le corps contient l'adresse de l'instantané. L'adresse vient de la configuration du front (`SNAPSHOT_CONTACT_EMAIL`) : **sans elle, rien n'est affiché**. `retrait@atelier.example` est un exemple, jamais une valeur par défaut. Seulement sur un instantané affiché.

## Textes

`{days}` vaut 90 : constante du front, l'API ne la fournit pas avant la création. `{expiry}` est la date de `expiresAt` (date moyenne, fuseau du visiteur). `{time}` d'une reprise suit la règle existante. `{repo}` n'est pas traduit.

### Partage

| Emplacement | Français | English |
|---|---|---|
| Bouton | Partager | Share |
| Conditions | Toute personne qui a le lien pourra voir ce résultat, sans compte, pendant {days} jours et tant que les dépôts lus restent publics. Vous ne pourrez pas le supprimer. | Anyone with the link will be able to view this result, without an account, for {days} days and as long as the repositories read remain public. You will not be able to delete it. |
| Seconde phrase, résultat partiel | Le lien montrera ce résultat partiel tel quel. | The link will show this partial result as it is. |
| Créer | Créer le lien | Create link |
| En cours | Création du lien… | Creating link… |
| Libellé du champ | Lien de partage | Share link |
| Copier | Copier le lien | Copy link |
| Copie réussie | Lien copié. | Link copied. |
| Copie impossible | Copie impossible. Le lien est sélectionné : copiez-le à la main. | Could not copy. The link is selected: copy it manually. |
| Rappel, lien prêt | Visible par toute personne qui a ce lien. Disponible jusqu'au {expiry}, tant que les dépôts lus restent publics. | Anyone with this link can view it. Available until {expiry}, as long as the repositories read remain public. |
| Ouvrir | Ouvrir l'instantané (nouvel onglet) | Open snapshot (new tab) |
| Échec, titre | Le lien n'a pas été créé | The link was not created |
| Échec, message | Réessayez dans quelques instants. Le résultat reste affiché. | Try again in a moment. The result is still displayed. |
| Limite, titre | Limite de liens atteinte | Link limit reached |
| Limite, message | Vous pourrez créer un lien après {time} (heure locale). | You can create a link after {time} (local time). |
| Limite, sans heure | Réessayez plus tard. | Try again later. |
| Résultat expiré, titre | Ce résultat ne peut plus être partagé | This result can no longer be shared |
| Résultat expiré, message | Le service ne le garde qu'un temps limité. Relancez l'analyse, puis créez le lien : le résultat peut différer, et la relance compte dans la limite d'analyses. | The service only keeps it for a limited time. Run the analysis again, then create the link: the result may differ, and the new run counts toward the analysis limit. |
| Stockage plein, titre | Aucun nouveau lien pour le moment | No new links for now |
| Stockage plein, message | Le service n'a plus de place pour de nouveaux liens. Les liens existants fonctionnent toujours. | The service has no room for new links. Existing links still work. |
| Boutons | Réessayer / Relancer l'analyse | Try again / Run analysis again |

### Page d'un instantané

| Emplacement | Français | English |
|---|---|---|
| Encadré, titre | Instantané | Snapshot |
| Encadré, message | Analyse du {date} à {time}. Ce résultat est figé : le dépôt a pu changer depuis. Toute personne qui a ce lien peut le voir. Disponible jusqu'au {expiry}. | Analyzed on {date} at {time}. This result is frozen: the repository may have changed since. Anyone with this link can view it. Available until {expiry}. |
| Action | Analyser l'état actuel de ce dépôt | Analyze this repository now |
| Contact | Demander le retrait : {email} | Request removal: {email} |
| Objet du courriel | Demande de retrait d'un instantané | Snapshot removal request |
| Chargement, titre | Chargement de l'instantané | Loading snapshot |
| Chargement, message | Vérification de l'instantané… Cela peut prendre jusqu'à 30 secondes. | Checking the snapshot… This may take up to 30 seconds. |
| Sans JavaScript | JavaScript est nécessaire pour afficher un instantané. | JavaScript is required to display a snapshot. |
| Introuvable, titre | Instantané introuvable | Snapshot not found |
| Introuvable, intertitre | Ce lien ne mène à aucun instantané | This link does not lead to a snapshot |
| Introuvable, message | Aucun instantané n'est disponible à cette adresse. Vérifiez qu'elle est entière. | No snapshot is available at this address. Check that you have the whole address. |
| Introuvable, action | Analyser un dépôt | Analyze a repository |
| Non vérifiable et échec, titre | Instantané indisponible | Snapshot unavailable |
| Non vérifiable, intertitre | Impossible de vérifier l'instantané pour le moment | The snapshot cannot be checked right now |
| Non vérifiable, message | Nous ne pouvons pas vérifier que les dépôts qu'il montre sont toujours publics. Le lien n'est pas perdu : réessayez après {time} (heure locale). | We cannot check that the repositories it shows are still public. The link is not lost: try again after {time} (local time). |
| Limite, titre | Limite de consultation atteinte | Viewing limit reached |
| Limite, intertitre | Patientez avant d'ouvrir cet instantané | Wait before opening this snapshot |
| Limite, message | Trop d'instantanés ont été consultés depuis votre connexion. Le lien n'est pas perdu : réessayez après {time} (heure locale). | Too many snapshots were viewed from your connection. The link is not lost: try again after {time} (local time). |
| Sans heure (non vérifiable, limite) | Le lien n'est pas perdu : réessayez plus tard. | The link is not lost: try again later. |
| Échec, intertitre | Impossible d'afficher l'instantané | Could not display the snapshot |
| Échec, message | Le service n'a pas répondu comme prévu. Le lien reste le même : réessayez dans quelques instants. | The service did not respond as expected. The link is unchanged: try again in a moment. |
| Action de reprise | Réessayer | Try again |
| Titres du document | {repo}, instantané · atelier / {repo}, instantané partiel · atelier | {repo}, snapshot · atelier / {repo}, partial snapshot · atelier |

### Annonces (région `role="status"`)

| Moment | Français | English |
|---|---|---|
| Début de création | Création du lien en cours. | Creating the link. |
| Lien obtenu | Lien prêt. | Link ready. |
| Copie réussie | Lien copié. | Link copied. |
| Copie impossible, échec, limite, résultat expiré, stockage plein | le message ou le titre affiché | the displayed message or title |
| Instantané affiché | Instantané affiché : {workflows}. (ajouter « Résultat partiel. ») | Snapshot displayed: {workflows}. (add "Partial result.") |
| Instantané non affiché | le titre de l'écran | the screen title |

## Accessibilité (WCAG 2.2 AA)

- Focus : à la réussite, « Créer le lien » disparaît ; le focus passe à « Copier le lien », seulement s'il était encore sur ce bouton. En échec, limite, résultat expiré et stockage plein, le bouton reste le même élément et garde le focus. En copie impossible, le focus va au champ.
- Après le chargement d'un instantané ou son échec, le focus va au `h1`, comme pour une analyse.
- Messages d'état annoncés sans déplacer le focus (4.1.3) ; chaque nouvelle copie est annoncée.
- Le champ est décrit (`aria-describedby`) par le rappel des conditions.
- Cibles : boutons et champ de 48 px ; liens de 24 px de haut au moins. Texte du champ à 16 px.
- Rien ne repose sur la couleur seule. Reflux à 320 px sans défilement horizontal de la page ; l'adresse de contact passe à la ligne.
- Pas de message qui disparaît seul, pas d'info-bulle.

## Jetons et composants

Aucun nouveau jeton. `ShareToggle` : bord `--color-input`, fond `--color-card`, `--radius-md`. Panneau `ShareLink` : fond `--color-card`, bord `--color-border`, `--radius-lg`, marge intérieure et espacement de 12 et 8 px ; il réutilise `Alert` et `Button`.

## Front en deux PR

1. **Page d'un instantané** : route `/s/<id>`, lecture et ses états, `ResultPage` avec encadré et action, avertissement sans heure de reprise, contact de retrait, textes.
2. **Partage** : `ShareToggle` et `ShareLink` dans `result-page.tsx`, création et ses états, textes.

## Scénarios de tests UI

Page d'un instantané :

1. Mêmes nœuds et liens, graphe par défaut, langue du visiteur, date et échéance ; aucun appel d'analyse ; rendu serveur sans appel.
2. Quitter la page puis revenir : nouvelle lecture. Changement de langue : aucune.
3. « Analyser l'état actuel » lance une analyse, même après une analyse du même dépôt dans la visite.
4. Instantané partiel avec `quotaResetAt` : aucune heure de reprise. Instantané ancien avec une valeur inconnue : affiché.
5. Introuvable et adresse mal formée (aucun appel) : écran 49, même texte.
6. Non vérifiable et limite, avec heure du jour et d'un autre jour ; échec et délai de 30 s ; « Réessayer » réussit.
7. Contact présent avec le bon `mailto:` quand il est configuré, absent sinon.
8. `noindex`, `no-referrer`, `rel="noreferrer"` ; 320 px dans les deux langues sans défilement horizontal ; parcours au clavier.

Partage :

9. « Partager » replié par défaut, présent après un succès et un partiel, absent sans `analysisId`, en attente et en erreur ; replier conserve le lien.
10. Création lente puis réussie : un seul appel malgré deux activations, focus sur « Copier le lien », annonce. `200` et `201` : même rendu.
11. Copie réussie : le presse-papiers contient le lien absolu. Copie refusée : champ focalisé et sélectionné.
12. Échec, limite (date affichée si ce n'est pas aujourd'hui), résultat expiré, stockage plein : textes, focus conservé, aucune relance automatique.
13. Changement d'onglet et de langue : le lien reste.

## Décisions prises

- Conservation : 90 jours fixes depuis la création ; consulter ou repartager ne prolonge pas.
- Aucune suppression par le créateur en V1 ; retrait sur demande à une adresse de contact dédiée, à fournir avant la mise en ligne.
- Un instantané citant un dépôt qui n'est plus public n'est plus montré (sous 15 minutes) ; il s'affiche alors comme introuvable.
- Si cette vérification est impossible, l'instantané n'est pas montré.

## Non vérifié

- Maquettes relues par capture seulement ; pas de version sombre ; en anglais, seuls 52 et 53.
- Variantes `creating`, `copied`, `copyFailed`, `error`, `limited`, `stale`, `full` montrées dans le composant, pas dans un écran. La phrase du résultat partiel avant création n'est pas maquettée.
- Aucun essai sur appareil réel (presse-papiers, champ en lecture seule sur iOS, `mailto:`), ni avec un lecteur d'écran ou des utilisateurs. Textes anglais non relus par un anglophone.
- La hauteur ajoutée à 360 px (environ 30 px replié) vient de la maquette, non de l'application.
- L'avis du chef de projet sur la PR #61 n'a pas été lu : seule la demande de réduire le bloc sur mobile est traitée.
