# 0008 — Interface en français et en anglais

Statut : accepté le 2026-12-07. L'utilisateur a validé les cinq décisions (solution sans bibliothèque, ordre de détection, aucune langue dans l'URL, cookie sur choix manuel, retrait de `Issue.message`).

## Contexte
Exigence validée par l'utilisateur : dès la V1, l'interface est en français et en anglais, anglais par défaut, français selon la préférence du navigateur. La documentation n'est pas traduite. Le front est TanStack Start (rendu serveur, React 19) et n'a que deux langues et quelques dizaines de textes (`docs/design/8-analyse-depot.md`, qui les donne dans les deux langues depuis la PR #30). Aujourd'hui `<html lang="fr">` est écrit en dur.

Versions relevées le 2026-12-07 (voir `docs/veille/2026-12.md`).

## Options

| | A. Paraglide JS 3.5.0 | B. i18next 27.2.11 + react-i18next 18.0.3 | C. Dictionnaires TypeScript et `Intl`, sans bibliothèque |
|---|---|---|---|
| Principe | compilateur : messages JSON vers fonctions générées | catalogue interprété à l'exécution | deux objets typés, un contexte React |
| TanStack Start | exemple officiel `start-i18n-paraglide` (encore en `^2.4.0`) ; middleware au point d'entrée serveur | une instance par requête et transfert du catalogue au client, à assembler | rien de particulier : la langue passe par les données du routeur |
| Rendu serveur | `AsyncLocalStorage` isole les requêtes ; serveur et client doivent lire la même source | `useSSR(store, langue)` côté client | même valeur au serveur et à l'hydratation, par construction |
| Clés et paramètres typés | oui, à la compilation (README) | oui, via une déclaration `CustomTypeOptions` à maintenir ; vérification pouvant ralentir sur gros catalogues | oui : `const fr: Messages` doit avoir toutes les clés et signatures de `en` |
| Pluriels, dates, nombres | variantes sur `Intl.PluralRules`, formateurs `Intl` | pluriels et interpolation intégrés | `Intl.PluralRules`, `Intl.NumberFormat`, `Intl.DateTimeFormat` appelés directement |
| Poids navigateur | messages utilisés seulement, **toutes les langues** par défaut (séparation par langue expérimentale) ; non mesuré | 16 ko + 10,5 ko gzip, plus les catalogues (bundlephobia) | les textes des deux langues et quelques fonctions ; non mesuré |
| Changer de langue | `setLocale` recharge le document par défaut | immédiat | immédiat |
| Maintenance | dépôt poussé le 2026-12-05 ; 3.x récente | `react-i18next` poussé le 2026-11-30 ; très répandu | à notre charge, petite |
| Licences | MIT ; dépendances de compilation MIT, ISC (`semver`), BSD-2 (`dotenv`) | MIT (`html-parse-stringify` MIT) | aucune dépendance |
| Coût d'entrée | `project.inlang`, plugin Vite, code généré, arbre de compilation (`@inlang/sdk` et sa base) | configuration, instance par requête | environ une centaine de lignes de plomberie, à tester |

`use-intl` 4.15.2 (MIT, messages ICU) a été regardé sans être instruit : sa documentation ne dit rien ici du typage ni du rendu serveur hors Next.js.

## Décision
**Option C : des dictionnaires TypeScript et les API `Intl`.**

Raisons : deux langues, peu de textes, pas de traducteur externe ni de fichiers à échanger. Le seul point délicat, choisir la même langue au serveur et au navigateur, tient dans une fonction pure et une donnée du routeur. Le typage est celui de TypeScript, sans génération de code. Changer de langue ne recharge pas la page : un rechargement sur `/analyse` redemanderait l'analyse, et un résultat coupé par quota ou délai n'est pas en cache (ADR 0005), donc consommerait un jeton.

**Quand revoir** : une troisième langue, des textes confiés à des traducteurs, du texte riche, ou un catalogue qui devient pénible à relire (de l'ordre de 300 messages). Le successeur désigné est Paraglide, exemplifié par TanStack ; les messages étant des fonctions typées, la migration reste mécanique.

### Messages
- `en` est la référence : son type est celui que `fr` doit satisfaire. Une clé ou un paramètre manquant fait échouer `pnpm typecheck`.
- Un message à valeur est une fonction (`dependencies(count)`), jamais une concaténation dans le composant.
- Pluriels : `Intl.PluralRules(locale)`, avec la forme `other` en repli (le français a aussi `many`). En français `0` prend le singulier, en anglais non.
- L'anglais est l'anglais américain (`en-US`) pour les textes comme pour les formats ; le français est `fr-FR`. La région du navigateur n'est pas prise en compte : un visiteur `en-GB` voit le format américain.
- Dates et nombres : `Intl`, avec la langue de l'interface. Le fuseau du visiteur n'est connu qu'au navigateur : une date ou une heure n'est jamais mise en forme au rendu serveur (aujourd'hui tout ce qui en affiche vient de l'analyse, lancée par le navigateur ; à tenir pour #10).
- Aucun texte visible hors des dictionnaires : titres de document, `aria-label`, annonces, `<noscript>` et `ariaLabelConfig` de React Flow (ADR 0007) compris. Les noms venus du dépôt ne sont pas traduits.

### Détection et choix
Ordre : **cookie du choix manuel**, puis **`Accept-Language`**, puis **`en`**.
- `Accept-Language` : on parcourt les langues par qualité `q` décroissante et on retient la première dont la sous-étiquette primaire est `fr` ou `en` (`fr-CA` vaut `fr`) ; `q=0` est exclu. Un en-tête absent, illisible ou sans ces langues donne `en`. L'en-tête est une entrée non fiable : longueur bornée.
- La langue est décidée au serveur (`getRequestHeader` de `@tanstack/react-start/server`), mise dans les données de la route racine et réutilisée telle quelle par le navigateur. Le navigateur ne redétecte pas avec `navigator.languages` : il pourrait différer et casser l'hydratation. La donnée n'est pas redemandée à chaque navigation.
- Choix manuel : cookie `lang` (`en` ou `fr`, autre valeur ignorée), `Path=/`, `SameSite=Lax`, `Secure` en production, un an, **posé seulement quand le visiteur choisit**. Pas de `localStorage`, que le serveur ne voit pas.
- Le sélecteur « English » / « Français », dans l'en-tête de tous les écrans, change la langue sans recharger, met à jour le cookie et `lang`, sans relancer d'analyse ni perdre la saisie ou la sélection. Son rendu est décrit dans la passation (« Langues »).
- Les pages HTML répondent `Vary: Accept-Language, Cookie`, pour qu'aucun cache ne serve la mauvaise langue.

### URL et document
- **Aucune langue dans l'adresse** : ni préfixe, ni paramètre. `/analyse?repo=<owner>/<repo>` reste inchangée, et un lien partagé, dont celui de #10, s'affiche dans la langue de celui qui l'ouvre. Contrepartie : un moteur de recherche ne voit qu'une version par adresse (l'anglais), et on ne peut pas envoyer un lien « en français ».
- `<html lang>` vaut la langue rendue, au serveur comme après un changement. Le titre du document suit la langue.
- La disposition du graphe peut différer d'une langue à l'autre : la hauteur d'un nœud dépend de la longueur de ses textes. Elle reste reproductible pour une même langue et un même document (ADR 0007).

### Tests
- Négociation : table de cas (cookie valide ou non, `q`, `fr-CA`, `de,fr;q=0.8`, `fr;q=0`, en-tête vide ou hostile).
- Typage : `pnpm typecheck` garantit que `fr` est complet. Un test refuse un message vide ou identique à l'anglais sans exception déclarée.
- Pluriels à 0, 1, 2 dans les deux langues.
- Rendu serveur : requête avec `Accept-Language: fr` puis sans : `lang`, textes et `Vary` attendus ; le cookie l'emporte.
- Hydratation : aucune erreur ni changement de texte au chargement, dans les deux langues.
- Changement de langue sur un résultat affiché : textes et `lang` changent, **aucun nouvel appel** à l'analyse.

## L'API ne porte pas de texte d'interface
Règle : l'API transmet des codes (`Problem.code`, `Node.reason`, `truncationCauses`, `Issue.code`) et des valeurs (`summary`, `quotaResetAt`, `Retry-After`) ; **le front écrit tous les textes** et prévoit un message par défaut pour un code inconnu.

Constat au 2026-12-07, sur `backend/` de `main` et le contrat 0.5.0, avec la correction faite par la version 0.6.0 :

| Champ | État | Conduite |
|---|---|---|
| `Issue.message` | **retiré du contrat (0.6.0)** ; le code le remplit encore en français (`backend/src/graph/explore.rs`, `cause_message`, `failure_message`) | le front ne l'affiche jamais ; `dev-back` le retire en tranche 3 (le nom se retrouve par `nodeId`) |
| `Problem.title` | obligatoire au contrat ; aucune route ne le produit encore | le garder comme libellé de diagnostic en anglais, fixe par `code`, jamais affiché |
| `Problem.detail` | facultatif | ne pas l'émettre ; jamais affiché |
| `Node.name`, `Source.branch`, `occurrences[].location` | données du dépôt | affichées telles quelles, non traduites |

Le code n'est pas modifié ici. **Pour `dev-back`** : ne pas ajouter de texte destiné au visiteur ; en **tranche 3**, mettre le code en conformité avec le contrat 0.6.0 (retirer `message` d'`Issue`, `cause_message` et `failure_message`) et produire `Problem` avec un `title` anglais fixe, sans `detail`. D'ici là, un `message` en trop ne casse aucun client, qui l'ignore.

## Conséquences
- Pas de dépendance nouvelle ; un peu de code à nous (négociation, contexte, pluriels) avec ses tests.
- Les deux langues sont envoyées au navigateur.
- La passation fournit les textes dans les deux langues et le sélecteur (PR #30) ; tout nouveau texte s'ajoute dans les deux.
- Les réponses HTML varient selon deux en-têtes : un cache partagé devant le front sera moins efficace.
- Non vérifié ici : rien n'est implémenté ; en particulier le rendu de `<html lang>` par `shellComponent` après un changement de langue, la forme exacte de la donnée de route dans TanStack Start, et le poids réel.
