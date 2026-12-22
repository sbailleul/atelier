# 0010 — Contrat d'API généré depuis le code Rust, types du front générés depuis le contrat

Statut : accepté (décisions de l'utilisateur du 2026-12-11 : la documentation OpenAPI est générée depuis le code Rust, et le front base ses types sur elle). Le choix des outils et la méthode sont de l'architecte.

Amendé par l'[ADR 0012](0012-orval-client-et-schemas-du-front.md) (proposé) : la section « Types du front » passe d'`openapi-typescript` à `orval`, avec schémas Zod et client `fetch` côté serveur. Le reste de cet ADR reste en vigueur.

## Contexte
`docs/api/openapi.yaml` (0.8.0) est écrit à la main et décrit aussi le partage, pas encore développé ([ADR 0009](0009-instantanes-partageables.md)). Les tests du back valident les réponses contre lui ; les types de `frontend/src/analysis/contract.ts` en sont recopiés à la main.

## Décision

### Bibliothèque : `utoipa` 6.0.0 et `utoipa-axum` 0.3.0
| Option | Constat (2026-12-11) |
|---|---|
| **`utoipa` + `utoipa-axum` (retenu)** | stables du 2026-09-22, axum 0.8, OpenAPI 3.1 par défaut, MIT ou Apache-2.0 ; `OpenApiRouter` tire la route et sa documentation de la même annotation |
| `aide` | la stable 0.15.1 reste sur `schemars` 0.9 ; `schemars` 1 n'existe qu'en préversion (0.16.0-alpha.4) |
| Génération maison avec `schemars` 1.2.3 | schémas seuls : chemins et réponses resteraient à écrire à la main |

Aucune interface Swagger ni route servant le document : le fichier versionné suffit.

### Un fichier versionné, au même chemin
- `docs/api/openapi.yaml` reste suivi par Git, avec un en-tête « généré, ne pas modifier ». Sa publication (`docs/scripts/assets.mjs`) ne change pas.
- Le back expose `openapi()`, construit à partir du même routeur que `app()`.
- Le test `backend/tests/openapi.rs` échoue si le fichier diffère ; avec `UPDATE_OPENAPI`, il le réécrit. La CI le lance déjà (`cargo nextest`) : aucun workflow à changer.

```bash
docker compose run --rm -e UPDATE_OPENAPI=1 dev sh -c "cd backend && cargo test --locked --test openapi"
```

### Où écrire les textes et les contraintes
- Les descriptions en français sont les commentaires `///` des types, des champs et des handlers (première ligne d'un handler : `summary`). Ils deviennent publics : les notes internes passent en `//`, sans lien rustdoc dans un `///` exporté.
- Bornes, motifs et exemples sont des attributs `#[schema(...)]`. Ils ne sont pas déduits du code qui les applique : un test compare au moins `maxItems` à `Limits::default()`.
- `Retry-After` (description, entier, minimum 1) est ajouté par une seule passe sur le document, `utoipa` ne permettant que la description d'un en-tête.

### Exactitude des schémas
| Cas | Règle |
|---|---|
| Champ absent quand vide (`Option` et `skip_serializing_if`) | `#[schema(nullable = false)]`, sinon `utoipa` déclare `null`. Un test refuse tout type `null` dans le document |
| Champ obligatoire | tout champ hors `Option` l'est |
| Liste ouverte (`kind`, `reason`, `truncationCauses`, `Issue.code`) | type `string` (`value_type`), valeurs connues citées dans la description. Jamais d'`enum` |
| Listes fermées (`Node.status`, `Problem.code`) | `enum` ; `Problem.code` vient d'une énumération Rust réellement sérialisée |
| `status` et `reason` aplatis | schéma `NodeStatus` (`status` obligatoire, `reason` facultatif), composé avec `Node` en `allOf` |
| `analysisId`, ajouté aux octets de la réponse | schéma `AnalysisResponse` : `Graph` et `analysisId` facultatif. `Graph` seul n'en a pas |
| Valeur constante | `enum` à une valeur (`utoipa` n'a pas `const`) |

### Ce qui n'est pas encore développé
Le fichier généré décrit ce que le code sert, rien d'autre. La conception en avance s'écrit dans `docs/api/a-venir/<issue>-<slug>.yaml` : un extrait OpenAPI 3.1 des seuls chemins, champs et codes à venir, qui renvoie à `../openapi.yaml` pour l'existant.

1. L'architecte l'écrit avant le code ; front, back et maquettes s'y réfèrent.
2. La PR qui développe une partie la retire de l'extrait, dans la même PR, et signale tout écart. La revue d'architecture compare l'extrait retiré au fichier généré.
3. L'extrait vide est supprimé.

Ces extraits ne sont ni publiés, ni testés, ni utilisés pour générer des types. La partie « partage » du contrat 0.8.0 va dans `docs/api/a-venir/10-partage.yaml`, textes inchangés ; les renvois de l'ADR 0009 et de `docs/design/10-partage.md` au contrat 0.8.0 s'y rapportent.

### Version du contrat
`info.version` est écrite à la main dans le code, indépendante de la version du crate. Le premier fichier généré est **0.9.0** (il retire les routes non servies). Toute PR qui change des chemins ou des schémas incrémente la version mineure.

### Types du front : `openapi-typescript` 7.13.0
Cette section est remplacée par l'[ADR 0012](0012-orval-client-et-schemas-du-front.md) une fois accepté ; elle reste ici comme historique.

| Option | Constat |
|---|---|
| **`openapi-typescript` (retenu)** | types seuls, aucun code à l'exécution, option `--check`, `pnpm audit` sans alerte à l'essai |
| `@hey-api/openapi-ts` 0.99.0 | version 0.x ; 6 alertes dans ses dépendances à l'essai, dont une critique |
| `orval` 8.52.0 | génère des clients, plus large que le besoin : non essayé |

- Il déclare `typescript ^5.x` alors que le front est en 6. La génération et la compilation de son résultat ont réussi avec 6.0.3 : l'écart est admis par `peerDependencyRules` dans `frontend/pnpm-workspace.yaml`. **Il ne fonctionne pas avec TypeScript 7.**
- Le résultat, `frontend/src/analysis/api.gen.ts`, est versionné (comme `routeTree.gen.ts`), exclu du formatage et du lint.
- `pnpm api:types` le régénère ; `pnpm check`, déjà lancé en CI, échoue s'il n'est pas à jour.

```bash
docker compose run --rm dev sh -c "cd frontend && pnpm install --frozen-lockfile && pnpm api:types"
```

- `contract.ts` reste : ses types de l'API deviennent des alias du fichier généré ; `AnalysisFailure`, `AnalysisResult` et `isPartial`, propres au front, restent écrits à la main.
- Le contrôle à l'exécution (`isAnalysis`) reste écrit à la main, mais chaque forme doit couvrir toutes les clés du type généré : un champ ajouté ne compile pas tant qu'il n'est pas vérifié. Les jeux d'essai sont typés par ces mêmes alias.
- **Tolérance conservée** : les listes ouvertes restent des `string`, sans rétrécissement ; le code d'erreur reçu reste `string`, avec un texte générique pour l'inconnu.
- Pas de client généré (`openapi-fetch`) : une seule route est appelée.

### Livraison en deux PR
1. Back, branche `docs/openapi-genere` : cet ADR, la génération, le fichier 0.9.0, l'extrait « partage ».
2. Front, après le merge de la première : les types générés.

### Vérifier que rien n'est perdu
Une fois, dans la première PR : comparer l'ancien fichier (`origin/main`) au nouveau, `$ref` résolus et `allOf` fusionnés, avec un test temporaire non conservé. Chaque différence restante doit figurer ci-dessous ou être corrigée ; la liste va dans la description de la PR.

Différences admises :
- version, `license`, `operationId` ;
- paramètre et en-têtes écrits sur place au lieu de `components` ; noms de schémas ajoutés ;
- `const` devenu `enum` ; `description` à côté d'un `$ref` au lieu d'un `allOf` ;
- `format` entier et `minimum: 0` ajoutés ;
- `Problem.type` et `Problem.detail` retirés : jamais émis ;
- routes, schémas, codes et phrases du partage non développé, déplacés dans l'extrait.

## Conséquences
- Le contrat ne peut plus diverger des types sérialisés. Les statuts, codes, en-têtes et contraintes restent déclarés à la main : les tests qui valident les réponses contre le fichier restent nécessaires.
- Les listes de valeurs écrites dans les descriptions peuvent prendre du retard sur le code.
- **Une nouvelle route se conçoit dans l'extrait, mais le front n'a ses types qu'une fois le back livré** : pour elle, le back passe en premier.
- La revue du contrat se fait sur le diff du fichier généré.
- Le code du back porte les textes publics de l'API et devient plus verbeux.
- Passer à TypeScript 7 demandera un générateur compatible.
- Les rôles changent : `docs/api/openapi.yaml` est produit par `dev-back`, `docs/api/a-venir/` par l'architecte. `CLAUDE.md`, les définitions d'agents et le skill `bonnes-pratiques-architecture` sont à mettre à jour avec l'accord de l'utilisateur.

Versions et sources : [veille](../veille/2026-12.md).
