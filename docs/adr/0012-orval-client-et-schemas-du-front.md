# 0012 — `orval` génère les schémas Zod et le client du front, à la place d'`openapi-typescript`

Statut : proposé. Décisions de l'utilisateur du 2026-12-22 : remplacer `openapi-typescript` par `orval`, **avec un client `fetch` et avec Zod** ; adopter `minimumReleaseAge` ; accepter la disparition de `paths` et `operations`. Cet ADR remplace la seule section « Types du front » de l'[ADR 0010](0010-contrat-genere-depuis-le-code.md) ; le reste de l'ADR 0010 reste en vigueur : `utoipa`, le fichier `docs/api/openapi.yaml` versionné, le test `openapi`, `a-venir/`, la version du contrat. Le périmètre de génération, la migration et leurs garde-fous sont de l'architecte.

## Contexte
Chaîne actuelle : code Rust (`utoipa`) → `docs/api/openapi.yaml` → `frontend/src/analysis/api.gen.ts` (types seuls). Le front appelle le back par des `serverFn` TanStack Start, qui s'appuient sur du code écrit à la main (`src/server/request-analysis.ts`, `request-create-snapshot.ts`, `request-snapshot.ts` : trois `fetch` presque identiques). Ce code porte : les délais (`AbortSignal.timeout`, 40 s, 15 s, 30 s), l'adresse du visiteur (`X-Client-IP`), `redirect: "error"`, la lecture de `Retry-After`, la distinction « corps coupé par le délai » / « corps illisible », la conservation du seul `code` d'une erreur, et **aucune journalisation d'URL** (`/s/<id>` est la seule protection d'un lien : [ADR 0009](0009-instantanes-partageables.md), [ADR 0011](0011-hebergement-et-mise-en-production.md)). Le contrôle des réponses est écrit à la main (`contract.ts` : `isAnalysis`, des combinateurs ; `share.ts` : `isSnapshotReference` ; `snapshot.ts` : `isSnapshot`), **tolérant** aux clés inconnues et aux listes ouvertes (`kind`, `reason`, causes, codes) mais exigeant sur le reste.

Contraintes de l'ADR 0010 à conserver : fichiers générés versionnés et jamais édités à la main, contrôle de fraîcheur en CI (`pnpm check` lance `api:check`), sortie déterministe, test `openapi` du back inchangé.

Contraintes posées par l'utilisateur :
1. les appels au back ne partent **jamais du navigateur** : uniquement dans les `serverFn`, côté serveur ;
2. **pas de hooks React Query** : le projet n'a aucune bibliothèque de requêtes et cet ADR n'en introduit pas ;
3. un **mutator personnalisé** reprend la logique actuelle des `request-*.ts`.

Versions et sources : [veille](../veille/2026-12.md), sections « Générateur des types du front : `orval` » et « `minimumReleaseAge` ».

## Décision

### Outil : `orval` 8.53.0, version exacte, en `devDependencies`
La dernière stable du registre est la 8.55.0 (2026-12-21). Avec `minimumReleaseAge` à 7 jours, **la plus récente qui satisfait le délai est la 8.53.0** (2026-12-11, 11 jours ; la 8.54.0 du 12-17 n'a que 5 jours). Vérifiée dans le registre et l'archive publiée (lue, jamais exécutée) : MIT, `node >=22.18.0` (Node 26 conforme), option `--outdated` présente dans son binaire, moteur Zod 4 (`strictObject`, `looseObject`) et lecture de `type: [x, "null"]` d'OpenAPI 3.1 dans `@orval/zod` 8.53.0 (lecture du code ; le rendu réel reste à prouver à l'étape 1). **Décidé sauf avis contraire** : on épingle la 8.53.0, sans exception `minimumReleaseAgeExclude` (une exception vaut pour toutes les versions futures du paquet et annulerait la garde). On renonce aux 8.54.0 et 8.55.0 ; leur changelog est lu à l'étape 1. Ni `typescript` ni `prettier` ne sont imposés : la règle `peerDependencyRules` de l'ADR 0010 disparaît et **TypeScript 7 n'est plus bloqué par le générateur**.

`zod` 4.6.7 (2026-10-12, MIT, aucune dépendance) devient une **dépendance d'exécution** du serveur du front, en version exacte : c'est le seul ajout dans l'image de production ; `orval` et ses ~130 paquets restent dans les `devDependencies`.

### Garde de la chaîne d'approvisionnement : adoptée
`pnpm audit` ne voit que les failles déjà publiées, pas une version malveillante fraîche. Décisions :
- **`minimumReleaseAge: 10080`** dans `frontend/pnpm-workspace.yaml` : nombre de **minutes** (10 080 = 7 jours) à attendre après la publication d'une version avant que pnpm l'installe, dépendances transitives comprises ; défaut 1 440. Avec le réglage explicite, `minimumReleaseAgeStrict` vaut `true` : la résolution échoue si aucune version ne convient, au lieu de reculer. Source : https://pnpm.io/settings/dependency-resolution (lue le 2026-12-22 ; la page ne donne pas la version d'introduction, le paramètre est vérifié avec pnpm 12.26.0 à l'étape 1). La règle vaut pour tout le front : l'étape 1 mesure ce qu'elle refuse déjà.
- **Revue du diff de `pnpm-lock.yaml`** en PR 1, consignée dans la PR : nombre de paquets ajoutés, nouveaux scripts d'installation, nouveaux mainteneurs. `--frozen-lockfile` est déjà en CI.
- **Montées d'`orval` jamais automatiques** : même garde (ancienneté, diff du lockfile, `pnpm audit`), une par trimestre ou sur alerte de sécurité, dans une PR à part (skill `veille-techno`). Le rythme de l'éditeur (une version tous les 4 à 6 jours) n'est pas suivi.

### Fichiers générés
Un seul répertoire, `frontend/src/api/`, **entièrement généré** (aucun fichier écrit à la main dedans), exclu de `oxfmt` et `oxlint` comme l'est `api.gen.ts` aujourd'hui. Deux projets dans `frontend/orval.config.ts`, une même entrée : `../docs/api/openapi.yaml`.

| Fichier | Projet / `client` | Contenu | Importé par |
|---|---|---|---|
| `src/api/schemas.gen.ts` | `zod` | schémas Zod des réponses et des corps (`z.object` par défaut) | `src/server/*` (schémas) ; `contract.ts`, `share.ts`, `snapshot.ts`, `e2e/fake-backend.ts` (**types déduits seulement**) |
| `src/api/client.gen.server.ts` | `fetch`, avec `override.mutator` | une fonction par opération (`createAnalysis`, `createSnapshot`, `readSnapshot`, `health`) et ses types de réponse par statut | `src/server/request-*.ts` **seulement** |

Configuration de départ, **à valider par l'essai de l'étape 1** (les options viennent de la documentation d'orval et de son code 8.53.0 ; aucune génération n'a été lancée) :

```ts
import { defineConfig } from "orval";

export default defineConfig({
	zod: {
		input: "../docs/api/openapi.yaml",
		output: { client: "zod", mode: "single", target: "src/api/schemas.gen.ts" },
	},
	client: {
		input: "../docs/api/openapi.yaml",
		output: {
			client: "fetch",
			mode: "single",
			target: "src/api/client",
			fileExtension: ".gen.server.ts",
			override: { mutator: { path: "src/server/backend-fetch.ts", name: "backendFetch" } },
		},
	},
});
```

Pas de `react-query`, `swr`, `axios`, de mocks ni de `clean` (qui supprimerait des fichiers voisins).

### Les appels ne partent jamais du navigateur
Trois garde-fous cumulés :
1. **Protection d'import de TanStack Start** : un fichier `*.server.*` est refusé dans le build du navigateur (le build échoue avec la trace d'import) ; `import type` est ignoré. Le client généré porte donc `.server.ts` dans son nom (source : https://tanstack.com/start/latest/docs/framework/react/guide/import-protection ; fonctionnalité annoncée expérimentale) ;
2. **test Vitest `src/api/guard.test.ts`** : aucun fichier de `src/` hors `src/server/` et hors tests n'importe `client.gen.server.ts` ni `backend-fetch.ts` ; `schemas.gen.ts` n'est importé hors de `src/server/` que par `import type` ; le client généré ne contient aucune URL absolue (`http://`, `https://`) : l'hôte vient du mutator ; la liste exacte des fichiers de `src/api/` est vérifiée (détecte un fichier obsolète) ;
3. **poids du navigateur** : `zod` absent du bundle du navigateur (contrôle de l'étape 1, puis un test sur le bundle si son coût est faible).

Les `serverFn` restent les seules portes (`POST`, donc protégées par le CSRF de Start), comme aujourd'hui.

### Mutator personnalisé : `src/server/backend-fetch.ts`
Fichier écrit à la main, serveur seul, qui reprend **la logique actuelle** des `request-*.ts` et que le client généré appelle à la place de `fetch` (`backendFetch<T>(url, init)`, `url` valant `/api/...`) :
- préfixe `backendUrl()` : l'hôte n'est jamais dans le code généré ;
- `redirect: "error"` ; `signal` fourni par l'appelant (`AbortSignal.timeout(…)` : 40 s, 15 s, 30 s inchangés, constantes conservées) ;
- en-têtes : `Content-Type` posé par le client généré ; `X-Client-IP` via `clientIpHeader(peer)` passé dans `options.headers` de l'appel généré ; aucun autre en-tête du visiteur ;
- lecture du corps : `response.json()`, avec la distinction « corps coupé par le délai → l'erreur remonte (absence de réponse) » / « corps illisible → `undefined` » ;
- renvoie `{ data, status, headers }` sans lever sur un statut d'erreur ; `Retry-After` reste lu par `seconds(headers.get("retry-after"))` (format « nombre de secondes » du contrat) ;
- **aucun `console.*`, aucune URL ni `/s/<id>` dans un message, y compris celui d'une erreur Zod** : les `issues` de Zod portent des chemins et parfois des valeurs reçues ; elles ne sont ni journalisées ni relayées, seul le succès de `safeParse` compte.

Les trois `request-*.ts` deviennent de minces enveloppes : appel de la fonction générée dans un `try`, `safeParse` du corps avec le schéma généré, puis mêmes `ok` / `failure` qu'aujourd'hui (`status`, `code` seul d'un corps d'erreur, `retryAfter`). Leurs tests existants (`fetch` simulé par `vi.stubGlobal`) **passent sans changement d'assertion** : c'est le test de non-régression de la migration. La détection d'un `200` qui n'est pas ce qu'on attend (`status: 500`) et la vérification `body.id === id` restent dans les enveloppes.

### Zod et le contrôle tolérant `isAnalysis` (accepté par l'utilisateur)
Aujourd'hui `isAnalysis` ignore les clés inconnues, accepte toute chaîne dans les listes ouvertes, exige des dates analysables, des entiers sûrs positifs et `schemaVersion === 1`. Le code de `@orval/zod` 8.53.0 écrit `z.object` par défaut, `z.strictObject` seulement avec l'option `strict`, `z.looseObject` pour un `additionalProperties` ouvert. Or le `z.object` de Zod 4 **ignore et retire** les clés inconnues sans erreur.

**Décision : schémas non stricts (défaut d'orval, option `strict` jamais activée).**
- Un back qui ajoute un champ (version mineure du contrat, ADR 0010) ne casse pas le front déployé avant lui : même tolérance qu'aujourd'hui.
- Les listes ouvertes sont des `string` dans le contrat, donc `z.string()` : rien à changer. Les `enum` fermés (`status`) restent fermés, comme aujourd'hui.
- Les clés en trop ne sont plus relayées au navigateur (`z.object` les retire) ; `looseObject` les garderait, sans utilité.
- La couverture « chaque clé du type généré est vérifiée » (le typage `object<T>` de `contract.ts`) devient **automatique** : schémas et types viennent du même contrat.
- Rejeté : tout `strict` (un champ ajouté par le back ferait échouer toute analyse tant que le front n'est pas redéployé).

**À éprouver à l'étape 1, avec `contract.test.ts` conservé comme spécification** : les `date-time` (`Date.parse` accepte des variantes que la validation ISO de Zod refuse, par défaut sans décalage horaire : prévoir `dateTimeOptions` d'orval si le back en émet), les entiers (`isCount`), `schemaVersion` (littéral `1` ou entier), et le coût d'un `safeParse` (la copie sans clés inconnues double la mémoire du graphe, côté serveur du front seulement).

**Écart de comportement** : il se règle d'abord par une option d'orval (`dateTimeOptions`, `override.zod`…) ou par un schéma de surcharge écrit à la main pour ce seul champ. Il ne remonte à l'utilisateur que s'il change un comportement visible (une réponse aujourd'hui acceptée qui serait refusée, ou l'inverse).

**Critère de coût** (seuil accepté par l'utilisateur) : mesuré sur l'analyse maximale de l'ADR 0005 (une réponse aux bornes : 20 000 nœuds, profondeur 10, la plus grosse fixture que le back peut produire), `safeParse` coûte au plus 50 ms de temps (médiane de 20 passes, après échauffement) et au plus 2 fois la taille du JSON en mémoire supplémentaire (tas mesuré avant et après). Au-delà, optimiser (schéma de surcharge allégé) avant de poursuivre.

### Ce qui est supprimé ou réécrit côté front
| Élément | Devenir |
|---|---|
| `src/analysis/api.gen.ts` | supprimé ; remplacé par `src/api/schemas.gen.ts` et `client.gen.server.ts` |
| `contract.ts` : `object`, `optional`, `arrayOf`, `isAnalysis` et les schémas manuels | supprimés ; les alias (`AnalysisRequest`, `Analysis`, `AnalysisNode`, `AnalysisEdge`) deviennent des types déduits des schémas ; restent `AnalysisFailure`, `AnalysisResult`, `isPartial` |
| `share.ts` : `isSnapshotReference` ; `snapshot.ts` : `isSnapshot` | supprimés ; schémas générés ; restent `isSnapshotId` / `isAnalysisId` (contrôle d'un identifiant avant tout appel, ADR 0009), `SHARE_DAYS`, `failureKind`, `shareFailureKind` |
| `request-analysis.ts`, `request-create-snapshot.ts`, `request-snapshot.ts` | réécrits en enveloppes minces ; restent les trois délais, `clientIpHeader`, `seconds` |
| `src/server/backend-fetch.ts` | **nouveau** (mutator) |
| `e2e/fake-backend.ts` | types importés depuis `src/api/schemas.gen.ts` |
| `paths`, `operations` | **disparaissent, accepté par l'utilisateur** ; le client généré les remplace par des types de réponse par statut. Si l'essai montre que les fichiers générés les réintroduisent, l'ADR est ajusté ; ils resteraient sans usage |
| `peerDependencyRules`, `openapi-typescript` | retirés |
| `.oxfmtrc.json`, `.oxlintrc.json` | `src/analysis/api.gen.ts` → `src/api/**` |

### Contrôle de fraîcheur, déterminisme, absence de réseau
- `pnpm api:types` : `orval` (les deux projets) ; `pnpm api:check` : `orval --outdated`, qui compare **les fichiers de tous les projets** à la sortie générée sans écrire, liste les fichiers manquants ou périmés et sort en code 1 (aide en ligne du binaire 8.53.0). `pnpm check` l'appelle déjà : aucun workflow à changer. Limites relevées dans le code : `--outdated` refuse `hooks.afterAllFilesWrite` et `output.docs` (aucun formateur après génération : le répertoire est exclu de `oxfmt`), et la détection des fichiers **obsolètes** ne joue qu'avec `clean` : on la remplace par la liste exacte de `guard.test.ts`. Repli si `--outdated` s'avère instable : régénérer puis `git diff --exit-code src/api`.
- L'en-tête généré porte le titre et `info.version` du contrat, sans date : la sortie est déterministe et change à chaque version du contrat, ce qui impose de régénérer. Preuve à l'étape 1 : **deux générations successives identiques octet pour octet**, pour chaque fichier.
- **Sans réseau** : la génération et `--outdated` réussissent avec le réseau coupé (`docker run --network none`, dépendances déjà installées). C'est la preuve qu'`orval` ne fait aucun appel réseau (ADR 0009), plus solide qu'un `grep` de son code.

### Journaux (ADR 0009)
`orval` est un outil de développement, hors de l'image de production. Le client généré, lui, **tourne en production** : il ne journalise rien, n'a pas d'hôte (le mutator le fournit) et ne reçoit que des chemins `/api/...`. Le test des journaux de la CI (ADR 0011 : aucun identifiant `/s/<id>` dans les journaux du conteneur de la pile complète) reste la garde de fin ; il reste vert à chaque PR de la migration.

## Alternatives
| Option | Constat |
|---|---|
| **`orval`, client `fetch` + Zod + mutator (retenu)** | demande de l'utilisateur ; supprime le contrôle manuel et trois recopies de `fetch` ; schémas et types issus du même contrat ; mais outil prévu pour des clients, mutator à écrire, `zod` en dépendance d'exécution |
| `orval` types seuls | proposition précédente, écartée par l'utilisateur : conservait `isAnalysis` et les `request-*.ts` |
| `orval` avec `react-query` / `swr` | écarté : hooks appelant le réseau depuis le navigateur, aucune bibliothèque de requêtes dans le projet. En introduire une serait un autre ADR, à valider |
| `openapi-typescript` 7.13.0 (outil actuel) | types seuls, 32 paquets, aucune alerte ; bloque TypeScript 7 (pair `^5`). **Plus un repli** : l'utilisateur a décidé de persévérer avec `orval` |
| `@hey-api/openapi-ts` | écarté (ADR 0010) : 0.x, alertes dans ses dépendances |

## Conséquences
- **Arbre de développement plus lourd** : ~132 paquets pour `orval` d'après la résolution du registre (32 pour `openapi-typescript`), dont tous ses clients installés sans usage. Aucune alerte connue, licences compatibles, mais `pnpm audit` n'a pas été lancé : étape 1. Un seul script d'installation relevé, `postinstall` d'`esbuild`. `zod` ajoute un paquet à l'image de production.
- **Moins de code écrit à la main** : disparaissent les combinateurs de contrôle (`contract.ts`, `share.ts`, `snapshot.ts`) et la triple recopie du `fetch` ; apparaît un mutator.
- **Un point de défaillance commun** : une régression du mutator touche les trois appels ; les tests de `request-*.ts` conservés et le test des journaux de la CI la couvrent.
- **Références à mettre à jour** (PR 115, à part) : `CLAUDE.md` et `.claude/agents/dev-back.md` citent `frontend/src/analysis/api.gen.ts` comme fichier généré ; il devient le répertoire `frontend/src/api/`. La commande de `dev-back` reste `pnpm api:types`.
- **Pas de repli** (décision de l'utilisateur) : un échec de l'essai se corrige dans la configuration ou par une surcharge, puis l'essai recommence.
- Le back n'est pas touché : `docs/api/openapi.yaml`, le test `openapi` et `UPDATE_OPENAPI` restent tels quels.

## Plan de migration (`dev-front`, plusieurs petites PRs, CI verte à chaque étape)
Chaque commande passe par `docker compose run --rm dev sh -c "cd frontend && …"`. Une issue par PR, rédigée par `chef-de-projet`. **Chaque PR cite l'ADR 0012 en URL absolue** (`blob/main/…` une fois sur `main`, sinon `blob/<sha>/…`). Aucune assertion de `request-*.test.ts` ne change.

**Étape 1 : essai jetable, non commité** (compte rendu dans la veille).
- Dans un **conteneur jetable, sans secret ni jeton** (aucune variable d'environnement du poste), `minimumReleaseAge` en place : `pnpm add -D --save-exact --ignore-scripts orval@8.53.0` et `pnpm add --save-exact --ignore-scripts zod@4.6.7`, puis `pnpm audit`, **avant** tout script d'installation. Ne lancer le `postinstall` d'`esbuild` que si `orval` en a besoin. Noter ce que `minimumReleaseAge` refuse déjà dans l'arbre actuel.
- Conditions d'acceptation, sur le vrai `docs/api/openapi.yaml` :
  1. génération et `orval --outdated` réussissent **réseau coupé** ;
  2. deux générations successives **identiques octet pour octet** ;
  3. valeurs nulles de l'OpenAPI 3.1 d'`utoipa` 6 (`type: [x, "null"]`) rendues en `nullable` / `nullish` exacts ;
  4. schémas disponibles par composant (`AnalysisResponse`, `Snapshot`, `SnapshotReference`…) ou, sinon, par opération, avec des alias possibles dans `contract.ts` ;
  5. `pnpm typecheck` vert avec les alias de `contract.ts` redirigés vers les fichiers générés ;
  6. le client généré n'a ni hôte, ni `console`, ni dépendance autre que `zod`, et passe par le mutator ;
  7. `fileExtension: ".gen.server.ts"` est accepté et la protection d'import fait échouer un import depuis un composant ;
  8. `orval --outdated` sort en 0 juste après la génération et en 1 après modification, suppression ou ajout d'un fichier ;
  9. les cas de `contract.test.ts` passent avec les schémas générés ; un écart se règle par une option d'orval ou un schéma de surcharge, et ne remonte à l'utilisateur que s'il change un comportement visible (« Zod et le contrôle tolérant ») ; le critère de coût de `safeParse` est tenu ;
  10. `zod` est absent du bundle du navigateur.
- Si une condition échoue : corriger la configuration ou la surcharge et recommencer. L'essai est exécuté pour de bon par `dev-front` avec `docker compose run --rm dev` (Docker est disponible).

**PR 1 : outillage et types.** `orval.config.ts`, `pnpm-workspace.yaml` (`minimumReleaseAge: 10080`, retrait de `peerDependencyRules`), `package.json` (`api:types`, `api:check`, `orval` 8.53.0 et `zod` en exacts, retrait d'`openapi-typescript`), `pnpm-lock.yaml` avec la **revue du diff consignée dans la PR**, génération de `src/api/`, `.oxfmtrc.json` / `.oxlintrc.json`, `guard.test.ts`. `contract.ts`, `share.ts`, `snapshot.ts`, `e2e/fake-backend.ts` importent leurs types des schémas générés (alias inchangés) ; `api.gen.ts` supprimé ; les contrôles manuels restent en place. Le client généré existe, il n'est pas encore appelé.

**PR 2 : mutator et `readSnapshot`** (le plus simple : un `GET`). `backend-fetch.ts` et ses tests ; `request-snapshot.ts` en enveloppe ; `isSnapshot` supprimé ; `isAnalysis` reste utilisé par `request-analysis.ts`.

**PR 3 : `createSnapshot`.** `request-create-snapshot.ts` en enveloppe ; `isSnapshotReference` supprimé.

**PR 4 : `analyzeRepository`.** `request-analysis.ts` en enveloppe ; `isAnalysis` et les combinateurs de `contract.ts` supprimés ; `contract.test.ts` devient le test des schémas générés (mêmes cas).

**PR 5 : documentation.** README (« Contrat d'API » : schémas et client générés par `orval`, ADR 0012 ; `pnpm api:check` échoue si périmé), relevé réel de l'étape 1 dans la veille, ADR 0012 « accepté ».

Vérification de chaque PR : `pnpm check`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e` ; pour les PR 2 à 4, l'image du front se construit et le test des journaux de la CI reste vert.

### Impact sur les autres rôles
- `dev-back` : aucun changement de code ; après une modification de contrat, il régénère `docs/api/openapi.yaml` (commande de l'ADR 0010) puis lance `pnpm api:types` ; `pnpm api:check` en CI rappelle l'oubli.
- Test `backend/tests/openapi.rs` et CI (`.github/workflows/ci.yml`) : inchangés.

## À valider par l'utilisateur
Rien : le passage de l'ADR à « accepté » se fait en PR 5.

Décisions de l'utilisateur (plus à valider) : périmètre client et Zod, `minimumReleaseAge`, disparition de `paths` et `operations`, **seuil de coût de `safeParse` (50 ms, 2 fois la taille du JSON)**, **pas de repli (on persévère avec `orval`)**, **tolérance de Zod acceptée** (schémas non stricts), mise à jour de `CLAUDE.md` et de `.claude/agents/dev-back.md` faite à part (PR 115). Décidé sauf avis contraire : `orval` 8.53.0 plutôt que la 8.55.0 avec exception.
