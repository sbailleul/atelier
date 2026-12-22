# 0012 — `orval` génère les types du front, à la place d'`openapi-typescript`

Statut : proposé. Décision de l'utilisateur du 2026-12-22 : remplacer `openapi-typescript` par `orval`. Cet ADR remplace la seule partie « Types du front » de l'[ADR 0010](0010-contrat-genere-depuis-le-code.md) (l'outil) ; le reste de l'ADR 0010 reste en vigueur : `utoipa`, le fichier `docs/api/openapi.yaml` versionné, le test `openapi`, `a-venir/`, la version du contrat. Le périmètre de génération et le plan sont de l'architecte.

## Contexte
La chaîne est : code Rust (`utoipa`) → `docs/api/openapi.yaml` → `frontend/src/analysis/api.gen.ts`. Le front n'en tire que des types, `components["schemas"][…]`, dans `contract.ts`, `share.ts`, `snapshot.ts` et `e2e/fake-backend.ts`. Les appels au back passent par des `serverFn` TanStack Start et du code écrit à la main (`src/server/request-*.ts`), qui porte les délais, l'adresse du visiteur, `Retry-After` et l'absence de toute journalisation d'URL ([ADR 0001](0001-socle-technique.md), [ADR 0009](0009-instantanes-partageables.md)). Le navigateur n'appelle jamais le back.

Contraintes de l'ADR 0010 à conserver : fichier généré versionné et jamais édité à la main, contrôle de fraîcheur en CI (`pnpm check` lance `api:check`), sortie déterministe, test `openapi` côté back inchangé.

Versions et sources : [veille](../veille/2026-12.md), section « Générateur des types du front ».

## Décision

### Outil : `orval`, version exacte, en `devDependencies`
Dernière stable du registre au 2026-12-22 : 8.55.0 (publiée la veille). Avec la garde ci-dessous (proposition), la version à épingler est la **8.53.0** (voir « Garde de la chaîne d'approvisionnement »). Licence MIT, `node >=22.19.0`. Ni `typescript` ni `prettier` ne sont imposés : la règle `peerDependencyRules` de l'ADR 0010 disparaît et **TypeScript 7 n'est plus bloqué par le générateur**. Hors de l'image de production (`pnpm install --prod`).

### Garde de la chaîne d'approvisionnement (propositions, soumises à l'utilisateur)
`pnpm audit` ne voit que les failles déjà publiées, pas une version malveillante toute fraîche. Propositions :
- **`minimumReleaseAge: 10080`** dans `frontend/pnpm-workspace.yaml` : ancienneté minimale en **minutes** (10 080 = 7 jours) avant qu'une version soit installée, dépendances transitives comprises ; défaut 1 440 (1 jour). Avec le réglage explicite, `minimumReleaseAgeStrict` vaut `true` : la résolution échoue si aucune version ne convient, au lieu de reculer. `minimumReleaseAgeExclude` exempte un paquet par son nom, **toutes versions** (ou un motif, ou `nom@version`). Source : https://pnpm.io/settings/dependency-resolution (lue le 2026-12-22 ; la documentation ne dit pas depuis quelle version de pnpm, ni le comportement exact avec `--frozen-lockfile` : à vérifier à l'étape 1 avec pnpm 12.26.0). La règle vaut pour tout le front, pas seulement `orval` : l'étape 1 mesure ce qu'elle refuse déjà.
- Revue du diff de `pnpm-lock.yaml` à l'étape 3 : nombre de paquets ajoutés, nouveaux scripts d'installation, nouveaux mainteneurs, consignés dans la PR. `--frozen-lockfile` est déjà en CI.
- Montées d'`orval` jamais automatiques, avec la même garde (ancienneté, diff du lockfile, `pnpm audit`) : une par trimestre, ou sur alerte de sécurité. Le rythme de l'éditeur (une version tous les 4 à 6 jours) n'est pas suivi.

**Conflit avec la 8.55.0.** Avec 7 jours, la 8.55.0 (2026-12-21) est refusée. Vérification de la 8.53.0 : publiée le 2026-12-11 (11 jours), MIT, `node >=22.18.0` (Node 26 conforme), 26 dépendances directes (`@orval/*` en 8.53.0), option `--outdated` présente dans `dist/bin/orval.mjs`. Elle convient. Reste à voir, à l'étape 1, si une dépendance transitive plus récente que 7 jours bloque l'installation.

| Option | Constat |
|---|---|
| **A. `minimumReleaseAge` + `orval` 8.53.0 (recommandée)** | aucune exception à maintenir ; on perd les 8.54 et 8.55 (changelog à lire à l'étape 1) |
| B. `minimumReleaseAge` + `minimumReleaseAgeExclude: [orval]` pour la 8.55.0 | exception par nom, valable pour toutes les versions futures d'`orval` : elle annule la garde pour ce paquet ; ses `@orval/*` doivent l'être aussi |
| C. pas de `minimumReleaseAge` | 8.55.0, mais aucune garde contre une version fraîche malveillante |

Recommandation : A. Le reste de l'ADR vaut pour les trois ; seule la version change.

### Périmètre : les types des schémas seulement, aucun client
Orval n'a pas de mode « types seuls » : ses valeurs de `client` génèrent toutes du code (`axios`, `fetch`, `react-query`, `zod`…). Mais sa configuration n'exige que `output.target` **ou** `output.schemas` ; sans `target`, seuls les schémas sont écrits. Retenu :

- `output.schemas = { path: 'src/analysis/api.gen.ts', type: 'typescript', mode: 'single' }` : un seul fichier, au même chemin qu'aujourd'hui ;
- pas de `target`, de `client`, de `mock`, de Zod ni de `operationManifest` ;
- `override.enumGenerationType: 'union'` : sans cela, orval écrit un objet `const` par `enum`, donc du code à l'exécution ;
- aucun formateur d'orval : le fichier reste exclu de `oxfmt` et `oxlint`.

Pourquoi pas un client (`fetch`) :
- il ferait des appels réseau depuis du code généré, avec des URL en dur ; or les appels sont faits côté serveur par du code écrit à la main, qui gère les délais, `Retry-After`, l'adresse du visiteur et la journalisation (aucune URL, ADR 0009). Un client généré doublonnerait ce code ou le contournerait ;
- `react-query`, `swr` et consorts produisent des hooks qui appelleraient le réseau depuis le navigateur : contraire à l'ADR 0001 ;
- une dépendance d'exécution (`axios`, ou un `mutator` à écrire) pour rien ;
- une seule route de l'API est appelée par fonction serveur : l'ADR 0010 avait déjà écarté un client.

Pourquoi pas Zod : le contrôle à l'exécution (`isAnalysis`) est écrit à la main, tolérant aux listes ouvertes et aux clés inconnues (ADR 0010) ; un schéma généré strict le contredirait et ajouterait la dépendance `zod` à l'exécution.

### Ce qui change pour le code du front
- Le fichier exporte des types nommés (`AnalysisRequest`, `Node`…), plus `components["schemas"][…]`. Les quatre fichiers qui l'importent passent à `import type { … } from "./api.gen.ts"`, en renommant à l'import ce qui heurte un global (`Node`).
- **`paths` et `operations` disparaissent.** Aucun code ne les lit aujourd'hui. Si un jour un type de réponse par route devient utile, ce sera `operationManifest` ou un `target` filtré, par un nouvel ADR.
- `contract.ts` garde son rôle (ADR 0010) : alias, `AnalysisFailure`, `AnalysisResult`, `isPartial` et `isAnalysis`, dont chaque forme couvre toutes les clés du type généré.

### Contrôle de fraîcheur et déterminisme
- `pnpm api:types` : `orval` ; `pnpm api:check` : `orval --outdated`, qui compare sans écrire et sort en code 1 si le fichier est manquant ou périmé. `pnpm check` l'appelle déjà : **aucun workflow à changer**. Si l'essai montre que `--outdated` est instable, repli : régénérer puis `git diff --exit-code`.
- L'en-tête généré porte le titre et `info.version` du contrat, sans date : la sortie est déterministe et change à chaque version du contrat. C'est voulu : une version qui change impose de régénérer.

### Journaux (ADR 0009)
Orval est un outil de développement lancé en local et en CI, sur un fichier local. Il ne fait aucune requête (pas de télémétrie relevée dans son code) et ne journalise que le titre de la spécification et des chemins de fichiers. Il n'entre ni dans l'image de production ni dans le chemin d'une requête : le test de l'image (aucun identifiant `/s/<id>` dans les journaux du conteneur) n'est pas concerné. Un test garde le fichier généré sans code ni URL (voir le plan).

## Alternatives
| Option | Constat |
|---|---|
| **`orval` types seuls (retenu)** | demande de l'utilisateur ; `--outdated` natif ; pas de dépendance à TypeScript ; mais prévu pour des clients : le « types seuls » passe par une configuration sans `target`, à prouver par l'essai |
| `orval` avec client `fetch` | écarté : voir ci-dessus ; plus large que le besoin |
| Rester sur `openapi-typescript` 7.13.0 | types seuls par conception, 32 paquets, aucune alerte ; mais bloque TypeScript 7 (pair `^5`, essai concluant seulement avec 6) |
| `@hey-api/openapi-ts` | déjà écarté (ADR 0010) : 0.x, alertes dans ses dépendances |

## Conséquences
- **Arbre de dépendances plus lourd** : 132 paquets d'après la résolution du registre (32 pour `openapi-typescript`), dont tous les clients d'orval, installés sans usage. Aucune alerte connue et toutes les licences compatibles (MIT pour 121 d'entre eux), mais `pnpm audit` n'a pas été lancé : il l'est à l'étape 1 du plan. Un seul script d'installation, celui d'`esbuild`.
- **Rythme de versions rapide** (une tous les 4 à 6 jours, la 8.55.0 a un jour) : version exacte, garde `minimumReleaseAge` si adoptée, montée dans une PR à part (skill `veille-techno`), trimestrielle ou sur alerte.
- **Option la plus proche si la contrainte « types seuls » n'est pas tenue** : si l'essai montre qu'orval écrit un client ou du code à l'exécution malgré cette configuration, ou ne traite pas le fichier utoipa, rester sur `openapi-typescript` (ou choisir un autre outil) relève de l'utilisateur. Cet ADR passe alors à « abandonné » et l'ADR 0010 reprend sa place.
- TypeScript 7 n'est plus retenu par le générateur ; la montée reste une PR distincte.
- Le back n'est pas touché : `docs/api/openapi.yaml`, le test `openapi` et `UPDATE_OPENAPI` restent tels quels. Le chemin du fichier généré, les noms de scripts, `CLAUDE.md` et la définition de `dev-back` restent valables.

## Plan d'implémentation (`dev-front`, une PR `feat/<issue>-orval`, en petites étapes)
Chaque commande passe par `docker compose run --rm dev sh -c "cd frontend && …"`. Une étape = un commit ; la CI reste verte à chaque étape.

1. **Essai jetable** (non commité). dans un **conteneur jetable, sans secret ni jeton** (aucune variable d'environnement du poste) : `pnpm add -D --save-exact --ignore-scripts orval@8.53.0` (`minimumReleaseAge` en place), puis `pnpm audit`, **avant** tout script d'installation ; n'exécuter le `postinstall` d'`esbuild` que si `orval` en a besoin pour fonctionner. Ensuite la configuration de l'étape 2 sur le vrai `docs/api/openapi.yaml`. Conditions d'acceptation : la génération et `orval --outdated` réussissent **réseau coupé** (`docker run --network none`, dépendances déjà installées), preuve qu'`orval` ne fait aucun appel réseau (ADR 0009) ; deux générations successives donnent un fichier **identique octet pour octet** ; les valeurs nulles de l'OpenAPI 3.1 d'`utoipa` 6 (`type: [x, "null"]`) sont rendues exactement ; le fichier généré passe `pnpm typecheck` avec les alias actuels de `contract.ts`, avant toute migration ; le fichier ne contient que des types (aucun `export const`, `function`, `fetch`, `axios`, chaîne `/api/`) ; `allOf`, `enum`, champs facultatifs (clé absente, jamais `null`) et listes ouvertes (`string`) sont corrects ; les noms des schémas n'ont pas été modifiés ; `orval --outdated` sort en 0 juste après la génération et en 1 après modification du fichier. Noter le résultat dans la veille : arbre réel (`pnpm ls --depth Infinity`), alertes, script `esbuild` à autoriser dans `pnpm-workspace.yaml` s'il le faut. Si une condition échoue : arrêter et rendre compte à l'utilisateur (voir Conséquences).
2. **Configuration.** `frontend/orval.config.ts` :
   ```ts
   import { defineConfig } from "orval";

   export default defineConfig({
   	api: {
   		input: "../docs/api/openapi.yaml",
   		output: {
   			schemas: { path: "src/analysis/api.gen.ts", type: "typescript", mode: "single" },
   			override: { enumGenerationType: "union" },
   		},
   	},
   });
   ```
   Si la configuration exige `target`, ajuster sans client (à valider à l'étape 1) plutôt qu'en ajouter un.
3. **Scripts et dépendances.** `pnpm-workspace.yaml` : `minimumReleaseAge: 10080` (si adopté). Revue du diff de `pnpm-lock.yaml` (voir la garde), consignée dans la PR. `package.json` : `"api:types": "orval"`, `"api:check": "orval --outdated"` ; retirer `openapi-typescript` ; `orval` en version exacte (8.53.0 si la garde est adoptée). `pnpm-workspace.yaml` : retirer `peerDependencyRules` (et son commentaire) ; ajouter l'autorisation d'`esbuild` seulement si pnpm l'exige. `pnpm install` met à jour `pnpm-lock.yaml`.
4. **Régénération.** `pnpm api:types` ; le diff de `api.gen.ts` est relu (noms, optionnalité).
5. **Migration des imports** dans `contract.ts`, `share.ts`, `snapshot.ts` et `e2e/fake-backend.ts` : `import type` nommés au lieu de `components["schemas"][…]` ; les alias exportés par `contract.ts` ne changent pas, les autres fichiers du front n'ont donc rien à modifier. Mettre à jour les commentaires d'en-tête qui citent `openapi-typescript` ; `.oxfmtrc.json` et `.oxlintrc.json` gardent le même chemin.
6. **Tests.** Les tests existants (`contract.test.ts`, `snapshot.test.ts`, `share.test.ts`, fixtures typées par les alias) doivent passer sans changement : `pnpm typecheck` prouve que les formes couvrent toutes les clés. Ajouter un test Vitest `src/analysis/api-gen.test.ts` qui lit `api.gen.ts` et échoue s'il contient autre chose que des types : `export const`, `function`, `fetch`, `axios`, `http://`, `https://`, `import` hors `import type`.
7. **Documentation.** README, « Contrat d'API » : une phrase pour dire que les types sont générés par `orval` (ADR 0012) et que `pnpm api:check` échoue si le fichier est périmé ; la commande reste `pnpm api:types`. Ajouter à la veille le relevé réel de l'étape 1.
8. **Vérification finale.** `pnpm check`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:e2e` ; l'image du front se construit et le test des journaux de la CI reste vert (aucun changement attendu : `orval` n'est pas dans l'image).

### Impact sur les autres rôles
- `dev-back` : aucun changement de code. Après une modification de contrat, il régénère `docs/api/openapi.yaml` (commande de l'ADR 0010) **puis** `pnpm api:types`, comme avant ; `pnpm api:check` en CI le rappelle si le second oubli arrive.
- Test `backend/tests/openapi.rs` : inchangé.
- CI (`.github/workflows/ci.yml`) : inchangée ; `pnpm check` porte le contrôle.
- Une mise à jour du texte de l'ADR 0010 et du README (cette PR) ; aucune autre documentation de rôle à modifier.

## À valider par l'utilisateur
1. Périmètre **types seuls, sans client ni Zod** (la décision de fond de cet ADR).
2. Un arbre de dépendances de développement environ quatre fois plus gros (132 paquets contre 32), pour un usage réduit aux types.
3. La version : 8.53.0 avec `minimumReleaseAge` (option A, recommandée), 8.55.0 avec exception (B) ou sans garde (C).
4. L'adoption de `minimumReleaseAge: 10080` (7 jours) et la cadence de montée (trimestrielle ou sur alerte).
5. La disparition des types `paths` et `operations` dans le fichier généré (non utilisés aujourd'hui).
6. Si l'essai de l'étape 1 échoue : rester sur `openapi-typescript` ou retenir un autre outil.
