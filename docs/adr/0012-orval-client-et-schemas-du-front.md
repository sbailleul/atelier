# 0012 — `orval` génère les schémas Zod et le client du front, à la place d'`openapi-typescript`

Statut : proposé ; l'essai jetable de l'étape 1 est fait et ses 10 conditions sont tenues (compte rendu : https://github.com/sbailleul/chara/pull/118), ses constats sont repris ci-dessous. Décisions de l'utilisateur du 2026-12-22 : remplacer `openapi-typescript` par `orval`, **avec un client `fetch` et avec Zod** ; adopter `minimumReleaseAge` ; accepter la disparition de `paths` et `operations`. Cet ADR remplace la seule section « Types du front » de l'[ADR 0010](0010-contrat-genere-depuis-le-code.md) ; le reste de l'ADR 0010 reste en vigueur : `utoipa`, le fichier `docs/api/openapi.yaml` versionné, le test `openapi`, `a-venir/`, la version du contrat. Le périmètre de génération, la migration et leurs garde-fous sont de l'architecte.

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
Un seul répertoire, `frontend/src/api/`, **entièrement généré**, à l'exception des tests `*.test.ts` (dont `guard.test.ts`) que le `clean` ciblé épargne (aucun autre fichier écrit à la main dedans), exclu de `oxfmt` et `oxlint` comme l'est `api.gen.ts` aujourd'hui. Deux projets dans `frontend/orval.config.ts`, une même entrée : `../docs/api/openapi.yaml`.

| Fichier | Projet / `client` | Contenu | Importé par |
|---|---|---|---|
| `src/api/schemas.gen.ts` | `zod` | schémas Zod des réponses et des corps (`z.object` par défaut) | `src/server/*` (schémas) ; `contract.ts`, `share.ts`, `snapshot.ts`, `e2e/fake-backend.ts` (**types déduits seulement**) |
| `src/api/client.gen.server.ts` | `fetch`, avec `override.mutator` | une fonction par opération (`createAnalysis`, `createSnapshot`, `readSnapshot`, `health`) et ses types de réponse par statut | `src/server/request-*.ts` **seulement** |

Configuration **validée par l'essai de l'étape 1** (elle remplace la configuration de départ) :

```ts
import { defineConfig } from "orval";

export default defineConfig({
	zod: {
		input: "../docs/api/openapi.yaml",
		output: {
			client: "zod",
			mode: "single",
			target: "src/api/schemas.gen.ts",
			clean: ["!client.gen.server.ts", "!**/*.test.ts"],
			override: {
				zod: {
					version: 4,
					generateReusableSchemas: true,
					generateCompanionTypes: true,
					generate: { param: true, query: false, header: false, body: true, response: true },
				},
			},
		},
	},
	client: {
		input: "../docs/api/openapi.yaml",
		output: {
			client: "fetch",
			mode: "single",
			target: "src/api/client.gen.server.ts",
			clean: ["!schemas.gen.ts", "!**/*.test.ts"],
			override: {
				enumGenerationType: "union",
				mutator: { path: "src/server/backend-fetch.server.ts", name: "backendFetch" },
			},
		},
	},
});
```

Sept surcharges par rapport à la configuration de départ, toutes nécessaires :
1. `zod.version: 4` : fixe la sortie au lieu de la déduire de la version de `zod` installée (déterminisme).
2. `generateReusableSchemas` et `generateCompanionTypes` : un schéma par composant du contrat, et les types `X` / `XOutput` à côté (`contract.ts` importe les `…Output`).
3. Pas de schémas d'en-tête ni de requête (`header: false`, `query: false`) : sinon `X-Client-IP` génère des schémas inutilisés (le mutator pose l'en-tête).
4. `target` en **chemin de fichier complet** : avec `target: "src/api/client"` et `fileExtension`, orval écrivait `src/api/client/chara.gen.server.ts`.
5. **`clean` ciblé** (`!<fichier de l'autre projet>`, `!**/*.test.ts`) : un `clean: true` nu fait supprimer à chaque projet le fichier de l'autre. Ces motifs permettent à `--outdated` de repérer un fichier en trop. Toute génération supprime donc les fichiers de `src/api/` qui ne sont ni générés ni `*.test.ts`.
6. `enumGenerationType: "union"` : pas d'objet exécutable par énumération.
7. Mutator nommé `backend-fetch.server.ts` (voir plus bas).

La sortie dépend de `tsconfig.json` (avec `allowImportingTsExtensions`, le client importe `../server/backend-fetch.server.ts` ; sans lui, l'import perd son `.ts` et `--outdated` signale le client comme périmé). Elle ne dépend ni du dossier de travail ni de la date.

Pas de `react-query`, `swr`, `axios` ni de mocks.

### Les appels ne partent jamais du navigateur
Trois garde-fous cumulés :
1. **Protection d'import de TanStack Start** : un fichier `*.server.*` est refusé dans le build du navigateur (le build échoue avec la trace d'import) ; `import type` est ignoré. Le client généré porte donc `.server.ts` dans son nom (source : https://tanstack.com/start/latest/docs/framework/react/guide/import-protection ; fonctionnalité annoncée expérimentale) ;
2. **test Vitest `src/api/guard.test.ts`** : aucun fichier de `src/` hors `src/server/` et hors tests n'importe `client.gen.server.ts` ni `backend-fetch.server.ts` ; `schemas.gen.ts` n'est importé hors de `src/server/` que par `import type` ; le client généré ne contient aucune URL absolue (`http://`, `https://`) **hors commentaires** (un `@pattern` en contient une) : l'hôte vient du mutator ; aucun `console` ; la liste exacte des fichiers de `src/api/`, `*.test.ts` compris, est vérifiée ;
3. **poids du navigateur** : `zod` absent du bundle du navigateur (contrôle de l'étape 1, puis un test sur le bundle si son coût est faible).

Les `serverFn` restent les seules portes (`POST`, donc protégées par le CSRF de Start), comme aujourd'hui.

### Mutator personnalisé : `src/server/backend-fetch.server.ts`
Fichier écrit à la main, serveur seul, qui reprend **la logique actuelle** des `request-*.ts` et que le client généré appelle à la place de `fetch` (`backendFetch<T>(url, init)`, `url` valant `/api/...` ; le type de `init` devient celui des options des fonctions générées) :
- préfixe `init.baseUrl`, **facultatif** (défaut `backendUrl()`) : l'hôte n'est jamais dans le code généré, et l'option `baseUrl` des trois `request-*.ts` (comptée par leurs tests, `http://api/api/analyses`) est conservée ;
- **retire `method` quand il vaut `GET`** : le client généré l'écrit toujours, alors que `request-snapshot.test.ts` attend `undefined` (équivalent pour `fetch`). Prototype validé ; à trancher en PR 2 (sinon une assertion change : `toBeUndefined()` devient `toBe("GET")`) ;
- `redirect: "error"` ; `signal` fourni par l'appelant (`AbortSignal.timeout(…)` : 40 s, 15 s, 30 s inchangés, constantes conservées) ;
- en-têtes : `Content-Type` posé par le client généré ; `X-Client-IP` via `clientIpHeader(peer)` passé dans `options.headers` de l'appel généré ; aucun autre en-tête du visiteur ;
- lecture du corps : `response.json()`, avec la distinction « corps coupé par le délai → l'erreur remonte (absence de réponse) » / « corps illisible → `undefined` » ;
- renvoie `{ data, status, headers }` sans lever sur un statut d'erreur ; `Retry-After` reste lu par `seconds(headers.get("retry-after"))` (format « nombre de secondes » du contrat) ;
- **aucun `console.*`, aucune URL ni `/s/<id>` dans un message, y compris celui d'une erreur Zod** : les `issues` de Zod portent des chemins et parfois des valeurs reçues ; elles ne sont ni journalisées ni relayées, seul le succès de `safeParse` compte.

Les trois `request-*.ts` deviennent de minces enveloppes : appel de la fonction générée dans un `try`, `safeParse` du corps avec le schéma généré, puis mêmes `ok` / `failure` qu'aujourd'hui (`status`, `code` seul d'un corps d'erreur, `retryAfter`). **Le `code` d'erreur est lu du corps brut** (`typeof code === "string"`), sans passer par le schéma `Problem` : `Problem.code` est une énumération fermée du contrat, alors qu'un code inconnu doit être relayé tel quel (test existant). Les schémas d'erreur ne sont donc pas utilisés. Leurs tests existants (`fetch` simulé par `vi.stubGlobal`) **passent sans changement d'assertion** : c'est le test de non-régression de la migration. La détection d'un `200` qui n'est pas ce qu'on attend (`status: 500`) et la vérification `body.id === id` restent dans les enveloppes.

### Zod et le contrôle tolérant `isAnalysis` (accepté par l'utilisateur)
Aujourd'hui `isAnalysis` ignore les clés inconnues, accepte toute chaîne dans les listes ouvertes, exige des dates analysables, des entiers sûrs positifs et `schemaVersion === 1`. Le code de `@orval/zod` 8.53.0 écrit `z.object` par défaut, `z.strictObject` seulement avec l'option `strict`, `z.looseObject` pour un `additionalProperties` ouvert. Or le `z.object` de Zod 4 **ignore et retire** les clés inconnues sans erreur.

**Décision : schémas non stricts (défaut d'orval, option `strict` jamais activée).**
- Un back qui ajoute un champ (version mineure du contrat, ADR 0010) ne casse pas le front déployé avant lui : même tolérance qu'aujourd'hui.
- Les listes ouvertes sont des `string` dans le contrat, donc `z.string()` : rien à changer. Les `enum` fermés (`status`) restent fermés, comme aujourd'hui.
- Les clés en trop ne sont plus relayées au navigateur (`z.object` les retire) ; `looseObject` les garderait, sans utilité.
- La couverture « chaque clé du type généré est vérifiée » (le typage `object<T>` de `contract.ts`) devient **automatique** : schémas et types viennent du même contrat.
- Rejeté : tout `strict` (un champ ajouté par le back ferait échouer toute analyse tant que le front n'est pas redéployé).

**Éprouvé à l'étape 1 (19 cas de `contract.test.ts` verts avec les schémas générés ; aucun écart visible avec un back conforme au contrat)** : les `date-time` (`Date.parse` accepte des variantes que la validation ISO de Zod refuse, par défaut sans décalage horaire : prévoir `dateTimeOptions` d'orval si le back en émet), les entiers (`isCount`), `schemaVersion` (littéral `1` ou entier), et le coût d'un `safeParse` (la copie sans clés inconnues double la mémoire du graphe, côté serveur du front seulement).

**Écart de comportement** : il se règle d'abord par une option d'orval (`dateTimeOptions`, `override.zod`…) ou par un schéma de surcharge écrit à la main pour ce seul champ. Il ne remonte à l'utilisateur que s'il change un comportement visible (une réponse aujourd'hui acceptée qui serait refusée, ou l'inverse).

**Critère de coût** (seuil accepté par l'utilisateur) : mesuré sur l'analyse maximale de l'ADR 0005 (une réponse aux bornes **du contrat** : 300 nœuds, 1 000 liens à 20 emplacements chacun, 100 `issues` ; les « 20 000 » sont la borne des emplacements, pas des nœuds ; la plus grosse fixture que le back peut produire), `safeParse` coûte au plus 50 ms (essai : 0,6 à 1,0 ms ; mémoire 0,06 à 1,87 ×, seuils tenus) de temps (médiane de 20 passes, après échauffement) et au plus 2 fois la taille du JSON en mémoire supplémentaire (tas mesuré avant et après). Au-delà, optimiser (schéma de surcharge allégé) avant de poursuivre.

### Ce qui est supprimé ou réécrit côté front
| Élément | Devenir |
|---|---|
| `src/analysis/api.gen.ts` | supprimé ; remplacé par `src/api/schemas.gen.ts` et `client.gen.server.ts` |
| `contract.ts` : `object`, `optional`, `arrayOf`, `isAnalysis` et les schémas manuels | supprimés ; les alias (`AnalysisRequest`, `Analysis`, `AnalysisNode`, `AnalysisEdge`) deviennent des types déduits des schémas ; restent `AnalysisFailure`, `AnalysisResult`, `isPartial` |
| `share.ts` : `isSnapshotReference` ; `snapshot.ts` : `isSnapshot` | supprimés ; schémas générés ; restent `isSnapshotId` / `isAnalysisId` (contrôle d'un identifiant avant tout appel, ADR 0009), `SHARE_DAYS`, `failureKind`, `shareFailureKind` |
| `request-analysis.ts`, `request-create-snapshot.ts`, `request-snapshot.ts` | réécrits en enveloppes minces ; restent les trois délais, `clientIpHeader`, `seconds` |
| `src/server/backend-fetch.server.ts` | **nouveau** (mutator) |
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
- **Risque noté** : si une borne du contrat baisse un jour (plafond de nœuds, d'emplacements), d'anciens instantanés encore stockés seraient refusés par les schémas générés. La surcharge `input.override.transformer` d'orval (retrait des bornes des réponses) n'a pas été essayée.
- **Pas de repli** (décision de l'utilisateur) : un échec de l'essai se corrige dans la configuration ou par une surcharge, puis l'essai recommence.
- Le back n'est pas touché : `docs/api/openapi.yaml`, le test `openapi` et `UPDATE_OPENAPI` restent tels quels.

## Plan de migration (`dev-front`, plusieurs petites PRs, CI verte à chaque étape)
Chaque commande passe par `docker compose run --rm dev sh -c "cd frontend && …"`. Une issue par PR, rédigée par `chef-de-projet`. **Chaque PR cite l'ADR 0012 en URL absolue** (`blob/main/…` une fois sur `main`, sinon `blob/<sha>/…`). Aucune assertion de `request-*.test.ts` ne change.

**Étape 1 : essai jetable : fait** (compte rendu : PR 118, `docs/veille/2026-12-orval-essai.md`). Les 10 conditions d'acceptation sont tenues, sans repli, avec la configuration validée ci-dessus. **Non vérifié** : Playwright et le test des journaux de la CI (pile complète), la construction de l'image de production avec `zod` (`pnpm install --prod`), TypeScript 7, le crate `backend` réel (la condition 3 repose sur une structure d'essai sous `utoipa` 6.0.0), des analyses de dépôts réels, `orval` 8.54.0 et 8.55.0. La PR 1 est la première à passer `orval` en CI.

**PR 1 : outillage, types et mutator** (la plus grosse ; aucune ligne d'exécution de production ne change).
- `orval.config.ts` validé ; `package.json` (`api:types`, `api:check`, `orval` 8.53.0 et `zod` 4.6.7 exacts, retrait d'`openapi-typescript`) ; `pnpm-workspace.yaml` (`minimumReleaseAge: 10080`, **`allowBuilds: { esbuild: false }`** : pnpm 12 refuse l'installation sinon, `ERR_PNPM_IGNORED_BUILDS` ; retrait de `peerDependencyRules`) ; `pnpm-lock.yaml` avec la revue du diff consignée dans la PR (essai : +114 versions, aucun nouveau script hormis `esbuild` refusé, 0 alerte) ; `.oxfmtrc.json`, `.oxlintrc.json`.
- Génération de `src/api/` ; suppression de `src/analysis/api.gen.ts`.
- **`src/server/backend-fetch.server.ts` avec ses tests** (statuts d'erreur sans lever, corps illisible, corps coupé par le délai, `redirect: "error"`, `baseUrl`, aucune URL ni identifiant dans une erreur) : le client généré l'importe, et sous un autre nom la protection d'import ne le couvrirait pas.
- `contract.ts`, `share.ts`, `snapshot.ts`, `e2e/fake-backend.ts` : types depuis les schémas (alias inchangés, contrôles manuels conservés).
- `src/api/guard.test.ts` (contrôles de « Les appels ne partent jamais du navigateur »).
- Absence de `zod` dans le bundle du navigateur : test sur `dist/client/` si un build dans un test coûte peu, sinon contrôle manuel consigné dans la PR.

**PR 2 : `readSnapshot`** (un `GET`). `request-snapshot.ts` en enveloppe ; décision sur `method: 'GET'` (mutator qui le retire, prototype validé, ou assertion changée) ; `isSnapshot` supprimé ; les cas de `snapshot.test.ts` portent sur le schéma `Snapshot` (dont `snapshot-v1.json`) ; `isAnalysis` reste pour `request-analysis.ts`.

**PR 3 : `createSnapshot`.** `request-create-snapshot.ts` en enveloppe (10 tests inchangés à l'essai) ; `isSnapshotReference` supprimé ; cas de `share.test.ts` sur `SnapshotReference`.

**PR 4 : `createAnalysis`.** `request-analysis.ts` en enveloppe (24 tests inchangés à l'essai) ; `isAnalysis` et les combinateurs de `contract.ts` supprimés ; `contract.test.ts` devient le test du schéma `AnalysisResponse` (mêmes 19 cas).

**PR 5 : documentation.** README (« Contrat d'API » : schémas et client générés par `orval`, ADR 0012 ; `pnpm api:check` échoue si périmé), ADR 0012 « accepté ».

Vérification de chaque PR : `pnpm check`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e` ; pour les PR 2 à 4, l'image du front se construit et le test des journaux de la CI reste vert.

### Impact sur les autres rôles
- `dev-back` : aucun changement de code ; après une modification de contrat, il régénère `docs/api/openapi.yaml` (commande de l'ADR 0010) puis lance `pnpm api:types` ; `pnpm api:check` en CI rappelle l'oubli.
- Test `backend/tests/openapi.rs` et CI (`.github/workflows/ci.yml`) : inchangés.

## À valider par l'utilisateur
1. Le passage de l'ADR à « accepté », en PR 5.

Décisions de l'utilisateur (plus à valider) : périmètre client et Zod, `minimumReleaseAge`, disparition de `paths` et `operations`, **pas de repli (on persévère avec `orval`)**, **tolérance de Zod acceptée** (schémas non stricts), **seuil de coût de `safeParse` accepté** (50 ms, médiane de 20 passes ; 2 fois la taille du JSON en mémoire supplémentaire), mise à jour de `CLAUDE.md` et de `.claude/agents/dev-back.md` faite à part (PR 115). Décidé sauf avis contraire : `orval` 8.53.0 plutôt que la 8.55.0 avec exception.
