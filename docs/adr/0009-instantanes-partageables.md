# 0009 — Instantanés partageables

Statut : proposé. **Trois points restent à valider par l'utilisateur** : la durée de conservation, la suppression et le sort d'un dépôt devenu privé (voir « À valider »).

## Contexte
L'issue #10 demande un lien qui réaffiche le même document de graphe (mêmes `nodes` et `edges`), sans compte, non modifiable en V1, avec une durée de conservation et une suppression définies. L'[ADR 0006](0006-preparer-les-instantanes.md) fixe déjà : le client n'envoie jamais le graphe, identifiant aléatoire d'au moins 128 bits, ni liste ni énumération, lecture selon `schemaVersion`. Il laissait ouverts le stockage, la durée, la suppression et les limites.

C'est la première donnée conservée durablement. Le service reste une seule instance ([ADR 0005](0005-bornes-et-debit.md)), l'hébergement n'est pas choisi (#38). Après la V1, une couche de modifications s'ajoutera au lien (#20, [ADR 0007](0007-rendu-du-graphe.md)) ; les résultats privés ne devront jamais être partageables (#50).

## Décision

### Qui fournit le document
Le serveur, seul.
1. Chaque analyse réussie est gardée en mémoire en attente de partage, et sa réponse porte un `analysisId` (128 bits aléatoires).
2. `POST /api/snapshots` ne reçoit que cet `analysisId`. Le back écrit le document qu'il a lui-même produit, sans `analysisId`.

Aucune route n'accepte de graphe : le service ne peut pas héberger un contenu composé par le client sous l'apparence d'une analyse. Un auteur peut toujours choisir ce que dit son propre dépôt public ; les textes restent traités comme non fiables.

La réserve en attente :
- 64 Mio au plus, 1 heure à partir de la fin de l'analyse, éviction du moins récemment utilisé (`moka`, déjà utilisé). Elle est distincte du cache des résultats de 5 minutes, et garde aussi les graphes que ce cache écarte (coupés par quota ou délai).
- Tant que le cache des résultats peut servir une réponse, son `analysisId` reste utilisable : une réponse servie par ce cache remet l'analyse dans la réserve. Sans cela, relancer après `analysis_expired` redonnerait le même identifiant mort.
- Perdue au redémarrage.

**`analysisId` absent : le résultat n'est pas partageable.** C'est le cas si le partage n'est pas configuré, ou si le document dépasse la taille maximale d'un instantané. Le front le sait avant de proposer le partage. #50 s'en servira : un résultat contenant du privé n'entre pas dans la réserve et ne reçoit pas d'`analysisId`, donc aucun lien ne peut en être créé.

### Une analyse, un lien
Partager deux fois la même analyse rend le même lien (`200` au lieu de `201`), y compris si deux créations arrivent en même temps. Un double clic ou deux visiteurs servis par le même cache ne multiplient pas les copies, et le nombre d'instantanés reste borné par le nombre d'analyses. Si l'instantané a disparu entre-temps (expiration, retrait), un nouveau est créé.

À revoir avec #20 ou avec une suppression par jeton : un lien partagé par plusieurs personnes ne peut appartenir à aucune en particulier.

### Identifiant et adresse
- 128 bits tirés du générateur du système (`getrandom`), écrits en 32 caractères hexadécimaux minuscules. Il n'est dérivé ni du contenu ni d'un compteur.
- Le back **et** le front vérifient `^[0-9a-f]{32}$` avant tout usage (nom de fichier, URL appelée) : aucune traversée de chemin possible.
- Adresse publique : `/s/<id>`, sans langue ([ADR 0008](0008-internationalisation.md)). Le front la construit à partir de sa propre origine ; le back ignore son adresse publique.
- Le lien est la seule protection : qui l'a peut lire. Il n'est pas journalisé par le back ni par le front. La page porte `noindex` et `referrer: no-referrer`, et ses liens externes `rel="noreferrer"`.
- Le navigateur demande l'instantané après le chargement de la page, par une fonction serveur en `POST`, comme pour l'analyse ([ADR 0005](0005-bornes-et-debit.md)) : jamais au rendu serveur ni dans un `loader`. Un robot sans JavaScript ou un aperçu de lien ne prolonge donc pas sa durée, et les dates sont mises en forme au navigateur (ADR 0008).

### Stockage : des fichiers
Un fichier JSON par instantané dans un dossier : `SNAPSHOT_DIR/<id>.json`.

```json
{ "formatVersion": 1, "createdAt": "2026-12-10T14:00:00Z", "graph": { "schemaVersion": 1 } }
```

(`graph` est abrégé.)

| Option | Pour | Contre |
|---|---|---|
| **Fichiers (retenu)** | aucune base ni migration, aucun code C ; un volume Docker suffit ; retirer un lien, c'est supprimer un fichier | une seule instance ; totaux recalculés par parcours du dossier |
| SQLite (`rusqlite` 0.44.0) | transactions, requêtes sur les dates et les tailles | dépendance en C, schéma et migrations, appels bloquants à isoler, pour deux opérations : écrire une fois, lire par clé |
| Base serveur (PostgreSQL) ou stockage objet | plusieurs instances | un service de plus, lié à un hébergement non choisi |

- Écriture : fichier temporaire, `sync_all`, puis renommage. Un instantané est entier ou absent.
- Un instantané n'est **jamais réécrit** en V1.
- `graph` est conservé et renvoyé tel quel (`serde_json::value::RawValue`, fonction `raw_value`), sans repasser par les types du domaine : mêmes `nodes`, mêmes `edges`, même après une évolution du code.
- Un `formatVersion` inconnu ou un fichier illisible donne `500 internal_error`, journalisé sans l'identifiant ; le fichier est laissé en place.
- La date de dernière consultation est la date de modification du fichier (`File::set_modified`, Rust 1.75).
- Écritures, mises à jour de date et purge passent par un même verrou. Les accès au disque ne bloquent pas l'exécuteur (`spawn_blocking`).

### Versions du format
Deux versions indépendantes : `formatVersion` (l'enveloppe sur disque) et `graph.schemaVersion` (le document).
- Avec une expiration repoussée à chaque consultation, **un lien consulté régulièrement ne meurt jamais** : tout document déjà écrit doit rester lisible. Un champ ajouté au graphe est facultatif à la lecture ; une valeur retirée d'une liste ouverte reste affichable (le front a déjà un texte générique). Rompre l'un ou l'autre incrémente `schemaVersion` et impose de lire les deux versions.
- Un instantané de la version 1, figé dans le dépôt, est relu par les tests du back et du front.
- Pour #20 : la couche de modifications sera un contenu distinct (fichier `<id>.layer.json` ou nouvelle enveloppe), le graphe analysé restant intact (ADR 0007). La réponse de lecture est déjà une enveloppe, à laquelle un champ s'ajoute sans casser le contrat. Plusieurs instances ou des écritures concurrentes feraient reconsidérer SQLite ou une base.

### Conservation (à valider)
**Proposition, non décidée par l'utilisateur : 90 jours après la dernière consultation.**
- Configurable par `SNAPSHOT_TTL_DAYS` (de 1 à 3650, défaut 90) sans toucher au code.
- Consulter le lien, ou le redemander par un nouveau partage de la même analyse, repousse l'échéance. `expiresAt`, dans les réponses, donne l'échéance si personne ne le consulte d'ici là.
- L'échéance n'est pas écrite dans le fichier : elle se calcule avec la durée en vigueur. Changer la durée vaut pour les liens existants ; **la réduire en supprime aussitôt**.

Application :
- à la lecture : un instantané échu est supprimé et traité comme inconnu ;
- par une purge au démarrage puis toutes les heures, qui supprime les échus et les fichiers temporaires abandonnés, et recalcule les totaux.

Un lien expiré et un lien qui n'a jamais existé reçoivent la même réponse `404 snapshot_not_found` : les distinguer demanderait de garder la trace des liens supprimés.

### Suppression et retrait
**Proposition : aucune suppression par le visiteur en V1.** Elle serait possible sans compte, au moyen d'un jeton secret remis à la création et gardé par le navigateur, mais elle demande une route, un écran et la fin du « une analyse, un lien », pour un document tiré de dépôts publics et sans donnée sur le demandeur. Le jeton perdu, elle ne servirait plus ; et le propriétaire d'un dépôt cité ne l'aurait jamais eu.

Restent :
- l'expiration ;
- le **retrait par l'exploitant** : supprimer `<id>.json` dans le volume. L'effet est immédiat, les totaux suivent à la purge. La voie par laquelle on le demande reste à choisir ; ce ne doit pas être une issue publique, qui diffuserait le lien. Une sauvegarde garde le fichier jusqu'à sa propre expiration.

Ajouter un jeton plus tard est compatible : un champ de plus à la création et une route `DELETE`. Les liens déjà créés n'en auraient pas.

### Limites contre l'abus
| Borne | Valeur | Dépassement |
|---|---|---|
| Taille d'un instantané (document JSON) | 2 Mio | pas d'`analysisId` : non partageable |
| Volume total | 1 Gio (`SNAPSHOT_MAX_TOTAL_MIB`, défaut 1024) | `503 snapshot_storage_full` |
| Nombre d'instantanés | 10 000 | `503 snapshot_storage_full` |
| Créations par client | 10 par heure, rafale de 3, compteur distinct de celui des analyses | `429 rate_limited` avec `Retry-After` |
| Corps de `POST /api/snapshots` | 2 Kio, JSON, champs inconnus refusés, lu en 5 s | `400 invalid_request` |

- Ordre : validation, réserve (`analysis_expired`), lien déjà créé (`200`, sans jeton de débit), débit, place, écriture.
- Le client est identifié comme pour l'analyse (`X-Client-IP`, ADR 0005).
- Quand le stockage est plein, on **refuse** les nouveaux liens sans évincer les anciens : sinon un abus détruirait les liens des autres. Les lectures continuent. `503` sans `Retry-After` : aucune échéance n'est connue.
- Pas de limite de débit à la lecture, comme pour les réponses en cache (ADR 0005) : le coût est local et l'identifiant ne se devine pas.
- La borne de 2 Mio couvre largement un graphe aux bornes de l'ADR 0005 avec des noms ordinaires (quelques centaines de Kio, estimation non mesurée) ; des noms très longs et de nombreuses occurrences peuvent la dépasser.

### Configuration
| Variable | Rôle | Par défaut |
|---|---|---|
| `SNAPSHOT_DIR` | Dossier des instantanés. Absente : partage désactivé, avec un avertissement au démarrage | absente |
| `SNAPSHOT_TTL_DAYS` | Jours sans consultation avant suppression (**à valider**) | 90 |
| `SNAPSHOT_MAX_TOTAL_MIB` | Volume total | 1024 |

Pas de dossier par défaut : dans un conteneur sans volume, les liens disparaîtraient au prochain déploiement sans que rien ne le dise. Un dossier inutilisable ou une valeur invalide fait échouer le démarrage. Partage désactivé : aucun `analysisId`, création en `404 analysis_expired`, lecture en `404 snapshot_not_found`.

En développement, Compose fournit un volume nommé ; l'image crée le dossier avec le propriétaire `dev`.

### Dépendances
`getrandom` 0.4.4 (MIT ou Apache-2.0), déjà dans `Cargo.lock` comme dépendance indirecte ; fonction `raw_value` de `serde_json` 1.0.157. Voir la [veille](../veille/2026-12.md).

## À valider
1. **Durée de conservation** : 90 jours après la dernière consultation ? Elle devra être reposée pour un lien modifiable (#20).
2. **Suppression** : expiration et retrait par l'exploitant seulement, ou jeton de suppression dès la V1 ? Et par quelle voie privée demander un retrait ?
3. **Dépôt devenu privé** : l'instantané ne rappelle jamais GitHub, il continue donc de montrer les noms, chemins et références lus quand le dépôt était public, tant que le lien est consulté. Acceptable avec le retrait sur demande ?

## Conséquences
- Première persistance : l'hébergement (#38) doit offrir un disque durable pour un dossier, ce qui écarte un système de fichiers éphémère sans volume. Une seule instance du back, comme déjà.
- Sauvegardes et déménagements doivent conserver les dates de modification (`tar`, `cp -p`, `rsync -a`) ; sinon les échéances repartent, sans perte.
- Les journaux d'accès d'un mandataire placé devant le front contiendraient les adresses `/s/<id>` : à régler avec l'hébergement.
- Un abus réparti peut remplir le stockage et bloquer les nouveaux liens, jusqu'à l'expiration ou un nettoyage par l'exploitant. Il peut même entretenir ses liens en les consultant. Rien de plus fin sans mesure.
- Pas d'alerte avant que le stockage soit plein.
- Un redémarrage rend `analysis_expired` les résultats affichés mais pas encore partagés : il faut relancer l'analyse, qui peut donner un graphe différent.
- L'ADR 0001, qui écartait toute base, reste vrai : un dossier de fichiers n'en est pas une.
