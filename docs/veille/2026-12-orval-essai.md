# Essai `orval` (ADR 0012, étape 1), compte rendu du 2026-12-22 (`dev-front`)

Étape 1 du plan de l'[ADR 0012](https://github.com/sbailleul/chara/blob/main/docs/adr/0012-orval-client-et-schemas-du-front.md) : essai jetable, **rien n'est migré et aucun fichier de `frontend/` n'est modifié par cette PR**. Les fichiers de l'essai (configuration, fichiers générés, enveloppes d'essai, scripts de mesure) sont restés dans une copie hors du dépôt, supprimée ensuite. Ce document en garde les résultats et la configuration validée. Il complète la section « Générateur des types du front : `orval` » de [2026-12.md](2026-12.md).

**Verdict : les 10 conditions d'acceptation sont tenues**, sans repli, avec sept surcharges de configuration (section « Configuration validée ») et huit corrections ou précisions à apporter à l'ADR (section « Écarts entre l'ADR et ce que l'essai a montré »). Aucun écart de comportement de Zod ne change un comportement visible avec un back conforme au contrat (section « Zod contre le contrôle manuel »).

## Environnement et méthode
- Image de développement du dépôt (`chara-dev`) : Node 26.14.0, pnpm 12.26.0, TypeScript 6.0.3, Vite 8.4.1, Vitest 5.1.2. Dépôt en base : `origin/main` au 2026-12-22 (contrat `docs/api/openapi.yaml` 0.11.0, 796 lignes).
- Conteneur jetable (`docker run --rm`, utilisateur non privilégié, **aucune variable d'environnement ni secret**, aucun jeton ; vérifié par `env | grep -i -E "token|secret|key"` : vide). La copie de travail ne contient ni `.env`, ni `.git`, ni `backend/` (sauf `snapshot-v1.json`, lu par un test).
- Installation : `minimumReleaseAge: 10080` en place, puis `pnpm add -D --save-exact --ignore-scripts orval@8.53.0`, `pnpm add --save-exact --ignore-scripts zod@4.6.7`, puis `pnpm audit`. **Aucun script d'installation n'a été lancé** : le `postinstall` d'`esbuild` n'est jamais exécuté, `orval` fonctionne sans lui (le binaire de plateforme vient de la dépendance facultative `@esbuild/linux-x64`).
- Génération, `--outdated`, tests et mesures : `docker run --network none` (réseau coupé) ; seules les installations ont eu le réseau.

## Chaîne d'approvisionnement
| Contrôle | Résultat |
|---|---|
| `pnpm audit` après ajout d'`orval` 8.53.0 et de `zod` 4.6.7 (avant tout script) | **« No known vulnerabilities found »** (relancé en fin d'essai, même résultat) |
| Arbre ajouté | **114 versions de paquets** ajoutées au `pnpm-lock.yaml`, aucune retirée (+1 172 lignes : 4 372 → 5 544). L'estimation de l'ADR (132) était une borne haute. `node_modules` : 362 Mo |
| Script d'installation | Un seul : `postinstall` d'`esbuild` 0.28.2. **pnpm 12.26.0 fait échouer l'installation sans `--ignore-scripts`** : `ERR_PNPM_IGNORED_BUILDS` (« Ignored build scripts: esbuild@0.28.2 »). Réglage retenu : `allowBuilds: { esbuild: false }` dans `pnpm-workspace.yaml` (installation puis génération vérifiées avec ce réglage) |
| `minimumReleaseAge: 10080` sur le lockfile actuel | Accepté par pnpm 12.26.0. `pnpm install --frozen-lockfile` répond « ✓ Lockfile passes supply-chain policies » : **le lockfile actuel ne contient rien de plus récent que 7 jours** |
| Ce que la règle refuse à une résolution à neuf (sans lockfile, `package.json` actuel) | 440 paquets dans les trois cas. Âge 0 contre 1 440 (défaut) : 7 lignes de différence ; âge 0 contre 10 080 : **49 paquets reculés** (11 %), dont `vite` 8.4.5 → 8.4.4, `rolldown` 1.5.1 → 1.5.0, `markdown-it`, `lru-cache`, `minimatch`, `zustand`, `seroval`. Rien n'échoue (`minimumReleaseAgeStrict` n'a pas été déclenché : une version plus ancienne existait à chaque fois) |
| Versions d'`orval` | 8.53.0 (2026-12-11) installée. Notes de version lues sur https://github.com/orval-labs/orval/releases : **8.54.0** (12-17) : contrôle de l'étendue `int32` en mode strict (Zod, Valibot), politique SSE configurable, `override.lockedRequestOptions`, remonte `@scalar/json-magic` à ^0.24.3 pour retirer `undici` 7.30.1, sans numéro d'avis ; **8.55.0** (12-21) : `ClientConfig.fetch`, correction de sérialisation `bigint`, content mapper TypeScript. Aucun changement incompatible listé, rien sur `--outdated`. **8.53.0** corrige GHSA-58mc-22m2-xq2p (les surcharges de propriétés ne sont plus lues dans la spécification). Rien qui justifie de déroger à `minimumReleaseAge` |
| `undici` 7.30.1 | Présent dans l'arbre (via `@scalar/json-magic` 0.16.1, dépendance d'`orval` 8.53.0), `pnpm audit` ne le signale pas. Hors production, et la génération ne fait aucun appel réseau (condition 1) |

## Résultat des 10 conditions
| # | Condition | Résultat | Preuve |
|---|---|---|---|
| 1 | Génération et `orval --outdated` **réseau coupé** | **Tenue** | `--network none` : code 0 dans les deux cas, durée de génération 0,5 s |
| 2 | Deux générations identiques octet pour octet | **Tenue** | Trois générations (dossier vidé avant la deuxième, par-dessus l'existant pour la troisième) : `diff -r` vide, SHA-256 identiques. Les mêmes empreintes sortent d'un second dossier (`schemas.gen.ts` `c6e6f4a1…`) |
| 3 | Valeurs nulles OpenAPI 3.1 d'`utoipa` 6 | **Tenue** | Le contrat réel **ne contient aucun `null`** (l'ADR 0010 l'interdit par test) : la condition est vérifiée sur une sortie réelle d'`utoipa` 6.0.0 (voir ci-dessous), non sur le contrat |
| 4 | Schémas par composant | **Tenue** avec `generateReusableSchemas` | `AnalysisRequest`, `AnalysisResponse`, `Graph`, `Node`, `Edge`, `Issue`, `Source`, `Summary`, `Version`, `Problem`, `Snapshot`, `SnapshotReference`, `SnapshotRequest`, `OpaqueId`, `Health`, `NodeStatus`, avec leurs types `…Output`. Par défaut (sans cette option) orval ne génère que des schémas **par opération** (`CreateAnalysisResponse`…) avec le graphe recopié en ligne dans deux d'entre eux |
| 5 | `pnpm typecheck` vert, alias de `contract.ts` redirigés | **Tenue** | `contract.ts`, `share.ts`, `snapshot.ts` et `e2e/fake-backend.ts` importent leurs types (`import type`, `…Output`) de `src/api/schemas.gen.ts` ; les noms exportés ne changent pas. `tsc --noEmit` (TypeScript 6.0.3) : 0 erreur, fixtures et e2e compris |
| 6 | Client sans hôte, sans `console`, sans autre dépendance que `zod`, par le mutator | **Tenue** | Seuls imports : `zod` (schémas) et le mutator (client) ; aucun `console` ; chemins `/api/...` seuls ; chaque fonction appelle `backendFetch`. **Précision** : le client contient `https://` une fois, dans un commentaire JSDoc (`@pattern ^https://github\.com/…`, tiré du schéma de `repositoryUrl`). Le test `guard.test.ts` doit retirer les commentaires avant de chercher une URL absolue |
| 7 | `fileExtension` `.gen.server.ts` et protection d'import | **Tenue** (avec une précision) | Le nom `client.gen.server.ts` est obtenu par `target: "src/api/client.gen.server.ts"` (voir plus bas), sans `fileExtension`. Un composant qui l'importe fait **échouer `pnpm build`** avec la trace d'import ; `import type` est accepté. **Un mutator nommé `backend-fetch.ts` n'est pas protégé** (un composant l'importe, le build passe, il entre dans le paquet du navigateur) : nommé `backend-fetch.server.ts`, il l'est |
| 8 | `--outdated` : 0 juste après, 1 après modification, suppression, ajout | **Tenue** avec `clean` ciblé | Sans `clean`, l'**ajout** d'un fichier n'est pas détecté (code 0). Avec `clean` ciblé (voir plus bas) : modifié → `outdated`, supprimé → `missing`, ajouté → `obsolete`, chaque fois code 1 |
| 9 | Cas de `contract.test.ts`, écarts, coût de `safeParse` | **Tenue** | Les 19 cas de `contract.test.ts` et les 27 de `snapshot.test.ts` (dont le vrai `snapshot-v1.json` du back) passent avec les schémas générés. Les trois fichiers `request-*.test.ts` (24 + 10 + 10 tests) passent avec des enveloppes d'essai, **sans changer une assertion**. Coût : section dédiée, seuils tenus |
| 10 | `zod` absent du paquet du navigateur | **Tenue** | `pnpm build` : aucun marqueur de Zod (`ZodError`, `$ZodType`, `safeParse`, `iso.datetime`) dans `dist/client/` ; `zod` est importé par un fragment de `dist/server/` comme **module externe** (non embarqué) : c'est bien une dépendance d'exécution, installée par l'étape `pnpm install --prod` de l'image |

Passages complets sur la copie : `pnpm check` (avec `api:check` = `orval --outdated`), `pnpm typecheck`, `pnpm test` (**955 tests, 35 fichiers, tous verts**), `pnpm build`, `pnpm audit`. Non lancés : Playwright, build de l'image du front (voir « Non vérifié »).

### Condition 3 : sortie réelle d'`utoipa` 6.0.0
Une structure d'essai (crate jetable, `utoipa` 6.0.0 avec `time`, `preserve_order`, `yaml`) contenant tous les types d'`Option` donne, sans `nullable = false` :

| Rust | OpenAPI 3.1 émis | Zod généré |
|---|---|---|
| `Option<String>` | `type: [string, "null"]`, absent de `required` | `zod.string().nullish()` |
| `Option<u32>` avec bornes | `type: [integer, "null"]`, `minimum`, `maximum` | `zod.int().min().max().nullish()` |
| `Option<Vec<String>>` | `type: [array, "null"]` | `zod.array(zod.string()).nullish()` |
| `Option<OffsetDateTime>` | `type: [string, "null"]`, `format: date-time` | `zod.iso.datetime({"offset":true}).nullish()` |
| `Option<bool>` | `type: [boolean, "null"]` | `zod.boolean().nullish()` |
| `Option<Inner>` (objet nommé) | `oneOf: [$ref, {type: "null"}]`, absent de `required` | `zod.union([Inner, zod.null()]).optional()` |
| champ **obligatoire** acceptant `null` (ajouté à la main dans l'essai) | `required` et `type: [string, "null"]` | `zod.string().nullable()` |
| `Option` avec `nullable = false` | `type: string`, absent de `required` | `zod.string().optional()` |

Tous sont exacts : absent et `null` acceptés quand le champ est facultatif, `null` seul quand il est obligatoire, `null` refusé quand le contrat dit `nullable = false`.

## Configuration validée
`frontend/orval.config.ts` tel qu'éprouvé (différences avec la configuration de départ de l'ADR en gras dans le texte qui suit) :

```ts
import { defineConfig } from "orval";

export default defineConfig({
	zod: {
		input: "../docs/api/openapi.yaml",
		output: {
			client: "zod",
			mode: "single",
			target: "src/api/schemas.gen.ts",
			// Only the files of the other project are kept: the directory is entirely generated.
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

Autour : `pnpm-workspace.yaml` avec `minimumReleaseAge: 10080` et `allowBuilds: { esbuild: false }` ; `package.json` avec `"api:types": "orval"`, `"api:check": "orval --outdated"`, `orval` 8.53.0 (dev) et `zod` 4.6.7 en exacts ; `.oxfmtrc.json` et `.oxlintrc.json` : `src/analysis/api.gen.ts` → `src/api/**`.

### Surcharges nécessaires et pourquoi
1. **`override.zod.version: 4`** : fixe la sortie au lieu de la déduire de la version de `zod` installée (déterminisme).
2. **`generateReusableSchemas: true`** et **`generateCompanionTypes: true`** : un schéma nommé par composant du contrat (condition 4) et les types `X` (entrée) et `XOutput` (sortie) à côté de chaque schéma. `contract.ts` importe les `…Output` (ils valent les `z.infer`).
3. **`generate.header: false` et `query: false`** : sans cela, un schéma d'en-tête `X-Client-IP` et ses constantes sont générés et inutilisés (le mutator pose l'en-tête).
4. **`target` en chemin de fichier complet** (`src/api/client.gen.server.ts`) à la place de `target: "src/api/client"` + `fileExtension: ".gen.server.ts"` : avec la configuration de départ, orval a écrit `src/api/client/chara.gen.server.ts` (un dossier, nommé d'après le titre du contrat). Le nom du fichier est ainsi stable.
5. **`clean` ciblé** : `clean: ["!<fichier de l'autre projet>", "!**/*.test.ts"]`. Un `clean: true` nu fait que chaque projet supprime le fichier de l'autre ; ces motifs gardent le fichier voisin et les tests. C'est ce qui permet à `--outdated` de repérer un fichier **en trop** (`obsolete`). Conséquence à connaître : toute génération **supprime** les fichiers de `src/api/` qui ne sont ni générés ni `*.test.ts`.
6. **`override.enumGenerationType: "union"`** (client) : pas d'objet exécutable pour chaque énumération (`ProblemCode`, `HealthStatus`…).
7. **Mutator nommé `backend-fetch.server.ts`** (et non `.ts`) pour que la protection d'import de TanStack Start le couvre (condition 7).

Autres faits : la sortie dépend de `tsconfig.json` (avec `allowImportingTsExtensions`, le client importe `../server/backend-fetch.server.ts` ; sans fichier `tsconfig.json`, l'import perd son `.ts` et `--outdated` signale le client comme périmé) ; elle ne dépend ni du dossier de travail ni de la date (mêmes empreintes dans deux dossiers). Taille de la sortie : `schemas.gen.ts` 18 430 octets (314 lignes), `client.gen.server.ts` 20 037 octets (610 lignes), contre 34 401 octets (767 lignes) pour `api.gen.ts` actuel. L'en-tête porte le titre et la version du contrat, sans date.

### Ce que le client généré donne
Une fonction par opération (`health`, `createAnalysis`, `createSnapshot`, `readSnapshot`), des types de réponse **par statut** (`createAnalysisResponse200`…, union `…Success` / `…Error`), des constructeurs d'URL (`getReadSnapshotUrl(id)` écrit `/api/snapshots/${id}` **sans encodage** : l'identifiant reste contrôlé par `isSnapshotId` avant tout appel). Les types du contrat (`AnalysisResponse`, `Graph`…) y sont recopiés en `interface` : doublon des types déduits de Zod, structurellement compatible (le typecheck passe), sans conséquence à l'exécution. `paths` et `operations` n'existent plus (accepté par l'utilisateur).

### Mutator essayé (prototype jetable, base de la PR)
- Signature : `backendFetch<T>(url: string, init: RequestInit & { baseUrl?: string }): Promise<T>`. Le type du second paramètre du mutator **devient** celui des options des fonctions générées : `baseUrl` (facultatif, défaut `backendUrl()`) y passe sans modifier le code généré. C'est ce qui conserve l'option `baseUrl` des trois `request-*.ts` et donc leurs assertions (`http://api/api/analyses`).
- Il pose `redirect: "error"`, lit le corps (`response.json()` ; si le signal est interrompu l'erreur remonte, sinon `undefined`) et renvoie `{ data, status, headers }` sans lever sur un statut.
- **Il retire `method` quand il vaut `GET`** : le client généré écrit toujours `method: 'GET'`, alors que `request-snapshot.test.ts` affirme `init.method` `undefined`. Sans cette ligne, **une assertion change** (`toBeUndefined()` → `toBe("GET")`). Les deux sont équivalents pour `fetch` ; la ligne garde l'ADR littéral (« aucune assertion ne change »). À trancher en PR 2.
- Les enveloppes lisent **`code` du corps brut** (`typeof code === "string"`), sans passer par le schéma `Problem` : `Problem.code` est une énumération **fermée** dans le contrat, alors que le test « relays a code it does not know, as it is » exige qu'un code inconnu soit relayé. Les schémas d'erreur (`generateEachHttpStatus`) ne servent donc pas et ont été retirés.

## Zod contre le contrôle manuel
`isAnalysis` et `AnalysisResponse.safeParse` comparés sur 39 cas d'un document d'essai. Aucune ne correspond à une réponse que le back produit : il valide ses réponses contre le contrat avec `should_validate_formats(true)` (`backend/tests/analyses.rs`).

| Entrée | `isAnalysis` | Zod généré | Visible avec un back conforme ? |
|---|---|---|---|
| Date `2026-12-07`, `Dec 7 2026`, `2026-12-07T10:00:00` (sans décalage), `…+0100`, avec espace, `1` | acceptée | **refusée** (`z.iso.datetime({offset: true})`) | Non : le back écrit du RFC 3339 (`time`). Acceptées par les deux : `…Z`, `…+01:00`, fractions jusqu'à 9 chiffres (`…10:00:00.123456789Z`) |
| `source.url` ou `node.url` : `not a url`, vide, sans schéma | acceptée | **refusée** (`z.url()`) | Non : `format: uri` est validé par les tests du back |
| `node.omittedEdges: 0` ou `1001` | acceptée | **refusée** (`min 1`, `max 1000`) | Non : le contrat dit 1 à 1000 |
| `summary.omitted.*` : 1001 | acceptée | **refusée** (`max 1000`) | Non |
| 301 nœuds, 101 `issues`, 21 `occurrences` | acceptée | **refusée** (`maxItems`) | Non aujourd'hui ; voir le risque ci-dessous |
| `analysisId` en majuscules ou trop court | acceptée | **refusée** (`pattern ^[0-9a-f]{32}$`) | Non |
| Clés inconnues (racine, source, nœud, lien, `summary.omitted`) | acceptée | **acceptée, clés retirées** de la sortie | Les clés en trop ne sont plus relayées au navigateur (décidé dans l'ADR) |
| Liste ouverte inconnue (`kind`, `reason`, cause, `code` d'`issue`, `provider`) | acceptée | acceptée | Identique |
| `status` de nœud inconnu, `schemaVersion` `"1"` ou `2`, champ requis absent, `null` pour un champ facultatif, entier non sûr, négatif ou décimal | refusée | refusée | Identique |
| `provider` ou `name` vides | acceptée | acceptée | Identique |

- **Ordre des clés** : la sortie d'un nœud commence par `status` (issu de `NodeStatus.and(...)`), puis `id`, `kind`… ; l'ordre n'a pas d'effet visible (JSON, comparaisons par valeur).
- **Risque à noter, non visible aujourd'hui** : `maxItems` et `pattern` rendent le schéma plus strict que ne l'est le contrat pour un **ancien instantané**. Le contrat promet qu'« un client le lit quand même » ; si une borne baissait un jour, d'anciens liens seraient refusés. Si ce risque compte, une surcharge existe (`input.override.transformer` d'orval, qui réécrit le contrat avant génération pour retirer ces bornes des réponses) ; **non essayée**. Aujourd'hui, le test `snapshot-v1.json` (vrai instantané du format 1) passe.

## Coût de `safeParse`
**Jeu de mesure** (fixé avant les mesures). L'ADR parle de « 20 000 nœuds » : le contrat plafonne `nodes` à **300**, `edges` à 1 000, `occurrences` à 20 par lien (soit 20 000 emplacements au plus, c'est sans doute ce que l'ADR visait) et `issues` à 100. Documents construits **au maximum du contrat** : 300 nœuds (dont 100 points d'entrée), 1 000 liens à 20 emplacements, 100 `issues`, `summary` complet. Quatre variantes de texte :
- **ordinaires** : emplacements de 30 caractères, noms de 40 (1,16 Mio, comparable aux 1,15 Mio de la [veille du 2026-12-11](2026-12.md)) ;
- **longues** : emplacements de 200 caractères, noms de 183 (4,48 Mio, comparable aux 4,37 Mio de la veille) ;
- **caractères de contrôle** : les mêmes en `\u0001` (6 octets chacun en JSON : 24,08 Mio, comparable aux 22 Mio) ;
- **minimales** : emplacements et noms de 10 caractères (0,76 Mio) : le pire rapport objets/octets.

Chaque variante est mesurée en enveloppe `AnalysisResponse` et en `Snapshot`.

**Méthode** : `node --expose-gc` 26.14.0, machine au repos (charge 1,3 sur 16 fils), conteneur sans réseau. Le document est lu une fois par `JSON.parse` (comme `response.json()`) et gardé. 5 passes d'échauffement, puis **20 passes** : médiane du temps de `safeParse` seul. Mémoire : `heapUsed` après deux `gc()`, avant et après avoir gardé la sortie à côté de l'entrée. Trois exécutions complètes du script, résultats stables.

| Variante | JSON | `safeParse` médiane (min – max sur 20) | `isAnalysis` médiane | Tas ajouté | Rapport au JSON |
|---|---|---|---|---|---|
| Ordinaires, analyse | 1,16 Mio | 0,9 – 1,0 ms (0,6 – 2,7) | 0,7 – 0,8 ms | 1,39 Mio | 1,20 × |
| Ordinaires, instantané | 1,16 Mio | 0,8 ms | n/a | 1,42 Mio | 1,23 × |
| Longues, analyse | 4,48 Mio | 0,7 ms (0,6 – 2,6) | 0,6 – 0,7 ms | 1,40 Mio | 0,31 × |
| Longues, instantané | 4,48 Mio | 0,8 ms | n/a | 1,41 Mio | 0,32 × |
| Contrôle, analyse | 24,08 Mio | 0,7 ms (0,6 – 1,8) | 0,6 ms | 1,40 Mio | 0,06 × |
| Contrôle, instantané | 24,08 Mio | 0,9 ms | n/a | 1,42 Mio | 0,06 × |
| Minimales, analyse | 0,76 Mio | 0,7 – 0,8 ms (0,6 – 1,6) | 0,6 ms | 1,41 Mio | **1,86 ×** |
| Minimales, instantané | 0,76 Mio | 0,8 ms | n/a | 1,42 Mio | **1,87 ×** |

**Seuils : tenus.** Temps 0,6 à 1,0 ms pour 50 ms permis (50 fois de marge) ; mémoire 0,06 à 1,87 × pour 2 × permis. Le temps ne dépend pas de la longueur des textes (une `string` n'est pas parcourue) ni, de façon sensible, de l'enveloppe. Le tas ajouté (~1,4 Mio) est celui des 22 000 objets recopiés ; les chaînes sont partagées, pas copiées : le rapport est donc d'autant plus faible que les textes sont longs, et **proche de la limite (1,87 ×) pour le document aux textes minimaux**. La marge est étroite seulement dans ce cas, où le document est petit (0,76 Mio) et le surcoût absolu de 1,4 Mio négligeable. Contrôle d'exactitude : une erreur à `edges[999].occurrences[19].location` est trouvée (chemin rapporté), la mesure traverse donc bien tout le document. Le contrôle manuel actuel a le même ordre de coût.

## Écarts entre l'ADR et ce que l'essai a montré
À reprendre par l'architecte dans l'ADR 0012 (aucune de ces corrections ne change sa décision) :
1. **« 20 000 nœuds »** (critère de coût) : le contrat plafonne les nœuds à 300 ; la borne de 20 000 est celle des emplacements. Le jeu de mesure ci-dessus est celui au maximum du contrat.
2. **`src/api/guard.test.ts` dans un répertoire « entièrement généré, aucun fichier écrit à la main »** : contradiction. Avec `clean`, la génération supprime tout fichier non généré ; le motif `!**/*.test.ts` du `clean` ci-dessus l'épargne (vérifié : le test survit à la génération et `--outdated` reste à 0). La liste exacte des fichiers du répertoire reste à tester, en y comptant les `*.test.ts`.
3. **Le mutator doit exister dès la PR 1** : le client généré l'importe ; sans le fichier, `pnpm typecheck` échoue. Soit le mutator (et ses tests) passe de la PR 2 à la PR 1, soit la PR 1 en porte une version minimale.
4. **pnpm 12 refuse l'installation** tant qu'`esbuild` n'est pas décidé (`ERR_PNPM_IGNORED_BUILDS`) : `allowBuilds: { esbuild: false }` entre dans la PR 1 (ni `--ignore-scripts`, ni autorisation du `postinstall`).
5. **Le nom du mutator** : `backend-fetch.server.ts`, pour que la protection d'import s'applique (l'ADR écrit `backend-fetch.ts`, que le test `guard.test.ts` seul garderait).
6. **Le préfixe de l'hôte** : l'ADR le prend dans `backendUrl()` ; les trois `request-*.ts` reçoivent aujourd'hui `baseUrl` en option (et leurs tests y comptent). Le mutator accepte `baseUrl` facultatif (défaut `backendUrl()`).
7. **`Problem.code` fermé** : les enveloppes ne doivent pas faire passer les corps d'erreur par le schéma `Problem` (un code inconnu serait perdu, contre le test existant) ; elles gardent la lecture brute de `code`.
8. **Le test d'URL absolue** : le test `guard.test.ts` « aucune URL absolue » doit ignorer les commentaires (une URL figure dans un `@pattern`).

## Proposition de découpage, affinée (PR 1 à 5)
Une issue par PR, à rédiger par `chef-de-projet` (aucune n'existe encore). Chaque PR cite l'ADR 0012 en URL absolue.

**PR 1 : outillage, types et mutator** (la plus grosse, mais aucune ligne d'exécution de production ne change).
- `orval.config.ts` ci-dessus ; `package.json` (scripts, `orval` 8.53.0 et `zod` 4.6.7 exacts, retrait d'`openapi-typescript`) ; `pnpm-workspace.yaml` (`minimumReleaseAge: 10080`, `allowBuilds: { esbuild: false }`, retrait de `peerDependencyRules`) ; `pnpm-lock.yaml` avec la revue du diff dans la PR (+114 versions, aucun nouveau script hormis `esbuild` refusé, 0 alerte) ; `.oxfmtrc.json` et `.oxlintrc.json`.
- Génération de `src/api/` ; suppression de `src/analysis/api.gen.ts`.
- `src/server/backend-fetch.server.ts` **avec ses tests** (statuts d'erreur sans lever, corps illisible, corps coupé par le délai, `redirect: "error"`, `baseUrl`, aucune URL ni identifiant dans une erreur).
- `contract.ts`, `share.ts`, `snapshot.ts`, `e2e/fake-backend.ts` : types depuis les schémas (diff de quelques lignes, fait et vérifié à l'essai).
- `src/api/guard.test.ts` : liste exacte des fichiers de `src/api/`, imports du client et du mutator limités à `src/server/`, `schemas.gen.ts` importé hors `src/server/` par `import type` seulement, aucune URL absolue **hors commentaires**, aucun `console`.
- Contrôle du paquet du navigateur sans `zod` (test sur `dist/client/`, si le coût d'un build dans un test est acceptable ; sinon laissé au contrôle manuel de la PR).

**PR 2 : `readSnapshot`.** `request-snapshot.ts` en enveloppe (prototype validé : 10 tests inchangés sauf, au choix, le test `init.method` ; voir le mutator) ; `isSnapshot` supprimé ; les cas de `snapshot.test.ts` portent sur le schéma `Snapshot` (dont `snapshot-v1.json`). `isAnalysis` reste pour `request-analysis.ts`.

**PR 3 : `createSnapshot`.** `request-create-snapshot.ts` en enveloppe (10 tests inchangés) ; `isSnapshotReference` supprimé ; cas de `share.test.ts` sur `SnapshotReference`.

**PR 4 : `createAnalysis`.** `request-analysis.ts` en enveloppe (24 tests inchangés) ; `isAnalysis` et les combinateurs de `contract.ts` supprimés ; `contract.test.ts` devient le test du schéma `AnalysisResponse` (19 cas, tous verts à l'essai).

**PR 5 : documentation.** README « Contrat d'API », ADR 0012 « accepté » avec les corrections ci-dessus, cette note de veille reportée dans [2026-12.md](2026-12.md) si l'architecte le souhaite.

Vérification de chaque PR : `pnpm check`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e` ; pour les PR 2 à 4, l'image du front se construit et le test des journaux de la CI reste vert.

## Non vérifié
- **Playwright** (`pnpm test:e2e`) et le **test des journaux de la CI** : non lancés (la copie de l'essai n'a ni Chromium câblé ni pile complète) ; le typecheck couvre `e2e/fake-backend.ts`.
- **Construction de l'image de production du front** avec `zod` : seule la présence de `zod` en import externe dans `dist/server/` est établie ; l'étape `pnpm install --prod` du Dockerfile n'a pas été exécutée.
- **TypeScript 7** : non essayé (affirmation de l'ADR, non contredite ni confirmée).
- **Sortie réelle du back** : la condition 3 repose sur une structure d'essai sous `utoipa` 6.0.0, pas sur le crate `backend` ; les mesures de coût sur des documents synthétiques, pas sur des analyses de dépôts réels ; la mesure est faite avec Node 26.14.0 du conteneur de développement, pas sur l'image de production.
- **`input.override.transformer`** d'orval (retrait des bornes des réponses) : mentionné, non essayé.
- **Intégration continue** : la PR 1 sera la première à passer `orval` en CI ; les actions n'ont pas été rejouées ici.
- Évolution d'`orval` 8.54.0 et 8.55.0 : changelogs lus, versions non essayées (hors `minimumReleaseAge`).
