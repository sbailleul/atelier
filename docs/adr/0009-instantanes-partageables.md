# 0009 — Instantanés partageables

Statut : accepté le 2026-12-10 pour les trois décisions de l'utilisateur : 90 jours fixes depuis la création ; aucune suppression par le créateur, retrait sur demande à une adresse de contact dédiée ; un dépôt devenu privé n'est plus visible. Les valeurs chiffrées qui en découlent (délai de 15 minutes, plafonds) sont des choix de l'architecte, listés dans « À confirmer ».

## Contexte
L'issue #10 demande un lien qui réaffiche le même document de graphe (mêmes `nodes` et `edges`), sans compte, non modifiable en V1, avec une durée de conservation et un retrait définis. L'[ADR 0006](0006-preparer-les-instantanes.md) fixe déjà : le client n'envoie jamais le graphe, identifiant aléatoire d'au moins 128 bits, ni liste ni énumération, lecture selon `schemaVersion`.

C'est la première donnée conservée durablement. Le service reste une seule instance ([ADR 0005](0005-bornes-et-debit.md)), l'hébergement n'est pas choisi (#38). Après la V1, une couche de modifications s'ajoutera au lien (#20, [ADR 0007](0007-rendu-du-graphe.md)) ; les résultats privés ne devront jamais être partageables (#50).

L'ADR 0006 voulait qu'afficher un graphe ne demande aucun appel à GitHub. La décision sur les dépôts devenus privés l'amende : le document reste autonome, mais **le montrer** demande une preuve récente que les dépôts lus sont toujours publics.

## Décision

### Qui fournit le document
Le serveur, seul.
1. Chaque analyse réussie est gardée en mémoire en attente de partage, avec la liste des dépôts constatés publics, et sa réponse porte un `analysisId` (128 bits aléatoires).
2. `POST /api/snapshots` ne reçoit que cet `analysisId`. Le back écrit le document qu'il a lui-même produit, sans `analysisId`.

Aucune route n'accepte de graphe : le service ne peut pas héberger un contenu composé par le client sous l'apparence d'une analyse. Un auteur peut toujours choisir ce que dit son propre dépôt public ; les textes restent traités comme non fiables.

La réserve en attente :
- 64 Mio au plus, 1 heure à partir de la fin de l'analyse, éviction du moins récemment utilisé (`moka`, déjà utilisé). Elle est distincte du cache des résultats de 5 minutes, et garde aussi les graphes que ce cache écarte (coupés par quota ou délai).
- Tant que le cache des résultats peut servir une réponse, son `analysisId` reste utilisable : une réponse servie par ce cache remet l'analyse dans la réserve. Sans cela, relancer après `analysis_expired` redonnerait le même identifiant mort.
- Perdue au redémarrage.

**`analysisId` absent : le résultat n'est pas partageable.** C'est le cas si le partage n'est pas configuré, ou si le document dépasse la taille maximale d'un instantané. Le front le sait avant de proposer le partage. #50 s'en servira : un résultat contenant du privé n'entre pas dans la réserve et ne reçoit pas d'`analysisId`.

### Une analyse, un lien
Partager deux fois la même analyse rend le même lien (`200` au lieu de `201`), y compris si deux créations arrivent en même temps, sans changer son échéance. Un double clic ou deux visiteurs servis par le même cache ne multiplient pas les copies. Si l'instantané a disparu entre-temps, un nouveau est créé. À revoir avec #20 : un lien partagé par plusieurs personnes n'appartient à aucune.

### Identifiant et adresse
- 128 bits tirés du générateur du système (`getrandom`), écrits en 32 caractères hexadécimaux minuscules, dérivés ni du contenu ni d'un compteur.
- Le back **et** le front vérifient `^[0-9a-f]{32}$` avant tout usage (nom de fichier, URL appelée) : aucune traversée de chemin.
- Adresse publique : `/s/<id>`, sans langue ([ADR 0008](0008-internationalisation.md)). Le front la construit à partir de sa propre origine.
- Le lien est la seule protection : qui l'a peut lire. Il n'est journalisé ni par le back ni par le front. La page porte `noindex` et `referrer: no-referrer`, ses liens externes `rel="noreferrer"`.
- Le navigateur demande l'instantané après le chargement de la page, par une fonction serveur en `POST`, jamais au rendu serveur ni dans un `loader` : un robot sans JavaScript ou un aperçu de lien ne consomme rien. Il le redemande à chaque ouverture de la page, sans le garder d'une page à l'autre.

### Stockage : des fichiers
Un fichier JSON par instantané : `SNAPSHOT_DIR/<id>.json`.

```json
{
  "formatVersion": 1,
  "createdAt": "2026-12-10T14:00:00Z",
  "expiresAt": "2027-03-10T14:00:00Z",
  "repositories": [{ "name": "example-org/example-repo", "id": 1234 }],
  "graph": { "schemaVersion": 1 }
}
```

(`graph` est abrégé. `repositories` reste interne : l'API ne le renvoie pas.)

| Option | Pour | Contre |
|---|---|---|
| **Fichiers (retenu)** | aucune base ni migration, aucun code C ; un volume Docker suffit ; retirer un lien, c'est supprimer un fichier | une seule instance ; index reconstruit en parcourant le dossier |
| SQLite (`rusqlite` 0.44.0) | transactions, requêtes sur les dates et les dépôts cités | dépendance en C, schéma et migrations, appels bloquants à isoler |
| Base serveur ou stockage objet | plusieurs instances | un service de plus, lié à un hébergement non choisi |

- Écriture : fichier temporaire, `sync_all`, puis renommage. Un instantané est entier ou absent, et **jamais réécrit** en V1.
- `graph` est conservé et renvoyé tel quel (`serde_json::value::RawValue`, fonction `raw_value`), sans repasser par les types du domaine.
- Un `formatVersion` inconnu ou un fichier illisible donne `500 internal_error`, journalisé sans l'identifiant ; le fichier est laissé en place.
- Un index en mémoire (taille, échéance) est construit au démarrage. Les écritures et la purge passent par un même verrou ; les accès au disque ne bloquent pas l'exécuteur (`spawn_blocking`).

### Versions du format
Deux versions indépendantes : `formatVersion` (l'enveloppe) et `graph.schemaVersion` (le document).
- Pendant 90 jours après un déploiement, les documents écrits par la version précédente doivent rester lisibles : un champ ajouté au graphe est facultatif à la lecture, une valeur retirée d'une liste ouverte reste affichable. Rompre l'un ou l'autre incrémente `schemaVersion` et impose de lire les deux versions pendant ce délai.
- Un instantané de la version 1, figé dans le dépôt, est relu par les tests du back et du front.
- Pour #20 : la couche de modifications sera un contenu distinct, le graphe analysé restant intact (ADR 0007). La réponse de lecture est déjà une enveloppe.

### Conservation : 90 jours fixes
- `expiresAt` = création + 90 jours, écrit dans le fichier. **Consulter ou repartager ne le repousse pas.**
- Constante du code, sans variable d'environnement. La changer ne vaudrait que pour les liens créés ensuite : une échéance annoncée est tenue, sauf retrait.
- Un instantané échu est supprimé à la lecture, et par une purge au démarrage puis toutes les heures (qui supprime aussi les fichiers temporaires abandonnés).
- Expiré, inconnu, retiré ou masqué : même réponse `404 snapshot_not_found`.
- La durée sera à reposer pour un lien modifiable (#20).

### Dépôt devenu privé : vérification à la consultation

#### Quels dépôts
**Tous les dépôts dont l'analyse a constaté qu'ils étaient publics** : le dépôt analysé et chaque dépôt référencé pour lequel `GET /repos` a répondu « public », que la suite de sa lecture ait réussi ou non. Chacun est enregistré avec le nom utilisé et son identifiant numérique GitHub.

Ne sont pas vérifiés les dépôts seulement **mentionnés** : référence jamais suivie (profondeur, quota, bornes), dépôt déjà « inexistant ou privé » à l'analyse, image de conteneur, déclaration invalide. Le document n'en contient que la référence écrite dans un fichier d'un autre dépôt, vérifié lui. Rien n'a été lu chez eux. Vérifier le dépôt déjà inaccessible rendrait illisible dès sa création tout instantané qui signale cette limitation.

#### Règle
L'instantané est montré **entier, ou pas du tout**. Un seul dépôt vérifié qui n'est plus public, et la réponse est `404 snapshot_not_found`, identique en statut, corps et en-têtes à celle d'un lien inconnu. Masquer seulement les nœuds concernés modifierait le document, demanderait de savoir ce que chacun révèle (liens, emplacements, compteurs) et dirait qu'un dépôt a changé.

« Plus public » : `404`, ou `private`/`visibility` autre que public ([ADR 0004](0004-recuperation-github.md)), ou **identifiant numérique différent** à ce nom (dépôt supprimé et recréé, ou nom repris après un renommage). Un dépôt renommé et resté public est suivi par sa redirection et garde son identifiant. Un dépôt supprimé masque aussi les instantanés qui le citent.

#### Cache et délai d'exposition
- Le résultat d'une vérification (public avec son identifiant, ou non) est gardé **15 minutes** en mémoire, par dépôt, commun à tous les instantanés (cache borné). Il est distinct du cache de visibilité de l'analyse.
- **Annonce : un dépôt devenu privé cesse d'être visible par les liens au plus tard 15 minutes après que GitHub le déclare ainsi.** Le délai de propagation chez GitHub n'est pas connu. Une page déjà ouverte, une capture ou une copie ne peuvent pas être reprises.
- Aucun résultat périmé n'est utilisé, même si GitHub ne répond pas.

#### Dépôt redevenu public
Le fichier n'est pas supprimé quand il est masqué : le lien réapparaît, au plus tard 15 minutes après, si le même dépôt (même identifiant) redevient public avant `expiresAt`. L'échéance ne s'arrête pas pendant ce temps. Le propriétaire qui veut une suppression définitive la demande (voir « Retrait »).

#### Coût et limites
Un appel `GET /repos` par dépôt non constaté depuis 15 minutes (plus ses redirections), en série. Une analyse ne cite au plus que quelques centaines de dépôts (200 opérations, ADR 0005), le plus souvent bien moins. Les dépôts très cités (`actions/checkout`) coûtent au plus 4 appels par heure pour tous les liens.

| Borne | Valeur | Dépassement |
|---|---|---|
| Lectures exigeant GitHub, par client | 30 par heure, rafale de 10 ; une lecture servie par le cache ne compte pas | `429 rate_limited` |
| Appels de vérification, tous clients | 1 000 par heure, rafale de 200, pour laisser le reste du quota (5 000) aux analyses | `503 snapshot_unavailable` |
| Vérifications simultanées | 4 | `503 snapshot_unavailable`, `Retry-After: 10` |
| Durée d'une vérification | 20 s ; le front accorde 30 s à l'appel | `503 snapshot_unavailable` ; ce qui est déjà constaté reste en cache, réessayer avance |

Ordre à la lecture : forme de l'identifiant, fichier et échéance, constats en cache (un « non public » donne `404`, tous publics donnent `200`), débit du client, place, puis appels. Un identifiant inconnu ne coûte aucun appel.

#### Quand GitHub ne répond pas
Quota épuisé (partagé avec les analyses), budget de vérification atteint, panne, délai, `401` du jeton, `403` ou réponse inattendue : **on ne montre pas**. Réponse `503 snapshot_unavailable` avec `Retry-After` (échéance du quota, 60 au moins ; sinon 10 à 60 s, ou le prochain jeton du budget). Un « non public » déjà constaté l'emporte et donne `404`.

**Conséquence assumée : pendant une panne de GitHub ou un quota épuisé, les liens qui n'ont pas été vérifiés dans les 15 dernières minutes sont illisibles**, alors que leur document est sur notre disque. Ils ne sont pas perdus, mais leur échéance court. Servir un ancien constat l'éviterait et allongerait d'autant l'exposition.

#### Limites de l'indistinction
La réponse est la même, pas forcément son temps : une vérification fait attendre là où un lien inconnu répond aussitôt. Si GitHub ne répond pas, un lien existant reçoit `503` et un lien inconnu `404`. Les deux n'apprennent quelque chose qu'à qui détient déjà l'identifiant.

### Retrait
**Aucune suppression par le créateur en V1.**

**Demande** : à une adresse de contact dédiée, affichée sur la page d'un instantané. Ni issue publique (elle diffuserait le lien), ni adresse personnelle. Elle est fournie hors du dépôt par la variable `SNAPSHOT_CONTACT_EMAIL` du **front** ; le back et l'API ne la connaissent pas. Absente : rien n'est affiché et le front avertit au démarrage. **La renseigner est une condition de mise en ligne** (#38) ; l'adresse reste à fournir.

**Exécution** par l'exploitant, sur le serveur, avec le binaire du back (aucune route d'administration, donc rien à authentifier) :

```text
backend snapshots remove <id>
backend snapshots remove-repository <owner>/<repo> [--dry-run]
```

La seconde retire **tous les instantanés qui citent le dépôt**, sans connaître de lien : dépôt analysé, dépendance vérifiée (`repositories`), ou simple mention (`graph.nodes[].namespace`, et le `name` d'une image ou d'une déclaration invalide qui le contient), sans distinction de casse. Elle compte ce qu'elle retire, sans afficher les identifiants. Pour un dépôt renommé, la lancer avec chaque nom. L'effet est immédiat ; les totaux suivent à la purge.

Un retrait ne bloque pas les créations futures : un dépôt encore public peut être analysé et partagé de nouveau. Une liste d'exclusion attendra un besoin réel. Les sauvegardes gardent les fichiers jusqu'à leur propre expiration.

### Limites contre l'abus à la création
| Borne | Valeur | Dépassement |
|---|---|---|
| Taille d'un instantané (document JSON) | 2 Mio, **à confirmer par la mesure** | pas d'`analysisId` : non partageable |
| Créations par client, court terme | 10 par heure, rafale de 3, compteur distinct des analyses | `429 rate_limited` |
| Créations par client, sur 24 h | 20 liens **et** 5 Mio | `429 rate_limited` |
| Volume total | 1 Gio (`SNAPSHOT_MAX_TOTAL_MIB`, défaut 1024) | `503 snapshot_storage_full` |
| Nombre d'instantanés | 10 000 | `503 snapshot_storage_full` |
| Corps de `POST /api/snapshots` | 2 Kio, JSON, champs inconnus refusés, lu en 5 s | `400 invalid_request` |

- Ordre : validation, réserve (`analysis_expired`), lien déjà créé (`200`, sans compter), débit, place, écriture.
- Le client est identifié comme pour l'analyse (`X-Client-IP`, ADR 0005). Les plafonds sur 24 h sont des compteurs `governor` (le volume avec `check_n`, un jeton par Kio), en mémoire, oubliés après 24 h d'inactivité et au redémarrage.
- Stockage plein : on **refuse** les nouveaux liens sans évincer les anciens, sinon un abus détruirait les liens des autres. `503` sans `Retry-After`.

**Risque restant, tel qu'il est.** Un client seul ne peut occuper, sur 90 jours, qu'environ 455 Mio (44 %) et 1 800 liens (18 %). **Trois adresses suffisent à remplir le volume sur la durée, et environ 200 le remplissent d'un coup** ; une plage IPv6 en fournit bien davantage. Le stockage plein bloque alors les nouveaux liens de tout le monde jusqu'à 90 jours, ou jusqu'à un nettoyage par l'exploitant. Il n'y a pas d'alerte. Aller plus loin demande des comptes ou une protection devant le service.

### Configuration
| Variable | Service | Rôle | Par défaut |
|---|---|---|---|
| `SNAPSHOT_DIR` | back | Dossier des instantanés. Absente : partage désactivé, avec un avertissement | absente |
| `SNAPSHOT_MAX_TOTAL_MIB` | back | Volume total | 1024 |
| `SNAPSHOT_CONTACT_EMAIL` | front | Adresse de retrait affichée. Jamais de valeur dans le dépôt (`.env.example` vide) | absente |

Pas de dossier par défaut : dans un conteneur sans volume, les liens disparaîtraient au déploiement suivant. Un dossier inutilisable ou une valeur invalide fait échouer le démarrage. Partage désactivé : aucun `analysisId`, création en `404 analysis_expired`, lecture en `404 snapshot_not_found`. En développement, Compose fournit un volume nommé ; l'image crée le dossier avec le propriétaire `dev`.

### Dépendances
`getrandom` 0.4.4 (MIT ou Apache-2.0), déjà dans `Cargo.lock` comme dépendance indirecte ; fonction `raw_value` de `serde_json` 1.0.157. Voir la [veille](../veille/2026-12.md).

## À confirmer
1. Le délai d'exposition de 15 minutes. Plus court coûte plus de quota GitHub ; plus long en coûte moins.
2. L'illisibilité des liens quand GitHub ne peut pas être consulté.
3. La taille maximale et les plafonds sur 24 h, après mesure de la taille réelle des documents (première PR du back).

## Conséquences
- Lire un lien dépend désormais de GitHub et consomme le quota du service. Le jeton limité au public (#38) devient plus important : s'il voyait du privé, la seule garde serait la vérification de `private` et `visibility`.
- Le premier affichage d'un lien peut prendre plusieurs secondes.
- Les noms d'un dépôt devenu privé restent sur le disque, masqués, jusqu'à l'échéance ou au retrait.
- Un lien encore utilisé meurt au bout de 90 jours.
- Hébergement (#38) : disque durable, une seule instance, adresses `/s/<id>` hors des journaux d'accès, adresse de contact renseignée, accès au serveur pour le retrait.
- **Derrière un mandataire, tant que le front ne connaît pas l'adresse réelle du visiteur, tous partagent les mêmes plafonds** (20 liens par jour pour tout le service) : à régler avant la mise en ligne (#38).
- Un redémarrage rend `analysis_expired` les résultats affichés mais pas encore partagés, et vide le cache des vérifications.
- L'ADR 0001, qui écartait toute base, reste vrai : un dossier de fichiers n'en est pas une.
