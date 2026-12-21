# Cadrage produit — visualiseur de dépendances

Statut : validé pour la V1 ; mis à jour pour la vue en graphe par défaut et l'édition prévue après la V1 (contrat d'API 0.6.0) ; interface en français et en anglais dès la V1 ; nom et identité acquis (chara) ; signalement des limitations en V1 (#49), résolution après (#50).

## Nom et identité
Décidé par l'utilisateur : le produit s'appelle **chara**. Le nom est acté, il n'est plus provisoire.

Origine : Chara est une étoile de la constellation du Bouvier. L'idée derrière ce nom est de mettre en avant le parcours de dépendance, tel un chien qui piste.

Le design est un mélange de deux concepts :
- **l'espace**, et notamment les constellations, pour les graphes de dépendance ;
- **la montagne** pour les pistes de randonnée, c'est-à-dire les parcours.

Les couleurs principales sont au nombre de trois :
- le **bleu nuit** (jusqu'au noir) pour l'espace ;
- le **blanc neige** pour les montagnes enneigées ;
- le **blanc-jaune d'étoile**, scintillant, pour les étoiles.

Pas encore décliné : l'`ux-designer` produit la déclinaison, à savoir les valeurs de couleurs, le contraste et l'accessibilité (WCAG 2.2 AA, voir les critères d'acceptation) et le rendu des graphes. Aucun code couleur ni maquette n'est fixé ici. Cette identité s'ajoute aux décisions existantes (dont le thème sombre selon le système) et n'en retire aucune.

## Vision
Des outils pour visualiser tout type de dépendances, techniques et fonctionnelles : workflows GitHub réutilisables, appels entre API, dépendances fonctionnelles, etc.

## Public
Développeurs, grand public.

## V1 : un seul parcours
Comprendre l'ensemble des workflows GitHub d'un dépôt.

1. L'utilisateur saisit l'URL d'un dépôt.
2. Le service analyse ses workflows et les dépendances réutilisables (workflows et actions).
3. L'utilisateur explore le graphe, affiché par défaut sur toutes les largeurs, mobile compris : zoom, recherche, filtres, détail d'un nœud. La vue en liste, équivalente et accessible, est à une bascule du graphe. En V1, le graphe est en lecture seule.
4. Il copie un lien partageable.

## Limitations (V1 : signalement)
Décidé : chaque nœud, de la racine aux feuilles, peut être soumis à une limitation (dépôt inaccessible, quota GitHub, borne d'analyse…) ; chaque exploration la met en évidence. En V1, chara signale seulement : aucune saisie d'identifiant ni action de résolution. Suivi : #49.

GitHub ne permet pas toujours de distinguer un dépôt privé d'un dépôt inexistant, et chara traite les deux de la même façon ([ADR 0004](https://github.com/sbailleul/chara/blob/main/docs/adr/0004-recuperation-github.md)) : le signalement dit « inexistant ou privé », jamais « privé ».

Décidé : source = workflows GitHub ; usage premier = comprendre l'ensemble ; pas de compte ; lien partageable.

## Critères d'acceptation proposés
- Un dépôt public avec workflows réutilisables produit un graphe de ses dépendances directes et transitives.
- Les références vers d'autres dépôts publics apparaissent avec leur version (`@ref`).
- Une référence illisible ou introuvable est signalée sans faire échouer le graphe ; un cycle ne bloque pas l'analyse.
- Dépôt introuvable, sans workflow, ou quota atteint sans rien avoir lu : message clair. Quota atteint en cours d'analyse : graphe partiel avec avertissement.
- Le lien partageable réaffiche le même document de graphe (mêmes nœuds et liens), pas forcément la même disposition (elle peut aussi différer d'une langue à l'autre).
- Le graphe est la vue par défaut ; sa lisibilité est mesurée à 300 nœuds et 1 000 liens.
- Chaque limitation est signalée sur le nœud concerné, avec sa cause, et résumée sur le résultat (#49).
- Utilisable au clavier, avec une vue en liste équivalente au graphe (WCAG 2.2 AA).

## Lien partagé (V1)
Décidé le 2026-12-10 (#10, [ADR 0009](../adr/0009-instantanes-partageables.md)) :
- un lien est conservé 90 jours à partir de sa création, sans prolongation, puis supprimé ;
- son créateur ne peut pas le supprimer ; un retrait se demande à une adresse de contact dédiée, affichée sur la page partagée (à fournir avant la mise en ligne) ;
- un dépôt devenu privé n'est plus visible par les liens : la consultation vérifie qu'il est toujours public (délai d'au plus 15 minutes). Si GitHub ne peut pas être consulté, le lien est momentanément illisible.
- un dépôt seulement mentionné (référence jamais lue : non suivie, inexistant ou privé, image de conteneur) reste nommé dans l'instantané, tel qu'il est écrit dans le fichier d'un autre dépôt. Il n'est pas vérifié ; seuls les dépôts lus et constatés publics le sont. Un retrait pour ce dépôt retire pourtant les instantanés qui le citent.

## Langues de l'interface (V1)
Décidé : les écrans, les messages d'erreur et les textes accessibles de l'application sont disponibles en français et en anglais. La langue est celle du choix manuel, sinon celle de la préférence du navigateur, sinon l'anglais. L'anglais est américain, formats de dates compris. Un sélecteur « English » / « Français » est toujours visible dans l'en-tête ; le choix est retenu un an par cookie. L'adresse ne porte aucune langue : un lien s'affiche dans la langue du visiteur, et seul l'anglais est indexable. La disposition du graphe peut différer d'une langue à l'autre. Le site de documentation, le README et GitHub ne sont pas traduits.

Critères d'acceptation :
- aucun texte visible ou accessible (libellés, messages d'erreur, titre de page, textes alternatifs, noms accessibles, annonces vocales) n'est codé en dur dans les composants ; un contrôle automatisé en CI le vérifie ;
- chaque texte existe dans les deux langues ; une traduction manquante fait échouer la CI ;
- un texte de l'API rédigé dans une seule langue (`message`, `title`, `detail`) n'est jamais affiché tel quel ;
- les dates, heures et nombres affichés suivent la langue de la page (`en-US` en anglais) ;
- le sélecteur est présent sur chaque écran ; après un choix, la langue est conservée à la visite suivante et l'emporte sur la préférence du navigateur ;
- l'attribut `lang` de la page correspond à la langue affichée, dès le rendu serveur ;
- les tests couvrent les deux langues : navigateur préférant le français, l'anglais, et une autre langue (anglais attendu), choix manuel contraire à cette préférence.

Les données issues du dépôt analysé (noms de workflows, chemins, références) ne sont pas traduites.

Solution technique, acceptée : sans bibliothèque, dictionnaires TypeScript typés et `Intl` ([ADR 0008](https://github.com/sbailleul/chara/blob/0e67b1795ad19e84c3e3abbc4fa78026e71d64e1/docs/adr/0008-internationalisation.md)). `Issue.message` est retiré de l'API : le front écrit tous les textes à partir des codes. Les textes anglais relèvent de l'ux-designer.

## Hypothèses à confirmer
- Dépôts **publics uniquement** en V1 ; le privé vient après (voir « Après la V1 »).
- Analyse limitée aux dépendances déclarées dans les YAML, sans exécution de code.
- Le lien désigne un instantané non modifiable : vrai pour la V1 seulement. Après la V1, un lien désigne un graphe que l'utilisateur peut modifier (voir « Après la V1 »). Effet sur le stockage : l'instantané V1 est écrit une fois et lu seul ; avec l'édition, le serveur conserve aussi les modifications rattachées au lien, qui devient un document vivant. Effet sur la durée de conservation : la question ouverte porte alors sur un document modifié, pas seulement sur un instantané ; une expiration doit être repoussée ou non à chaque modification, et le lien sans compte devient l'unique moyen d'accès, donc de suppression. À trancher avant l'édition.

## Hors périmètre V1
Autres sources (API, dépendances fonctionnelles), analyse d'impact, détection de problèmes, comptes, dépôts privés, résolution des limitations. L'édition du graphe et la résolution des limitations sont prévues ensuite (voir « Après la V1 »).

## À prévoir malgré tout
- Le modèle de graphe (nœuds, liens typés) ne doit pas être propre à GitHub.
- Stockage des instantanés : voir « Lien partagé (V1) » ; l'édition après la V1 ajoutera des modifications à conserver.
- Service public : limitation de débit, bornes sur la taille et la profondeur d'analyse.
- Quota de l'API GitHub.

## Décisions validées (V1)
- Saisie : URL complète du dépôt uniquement.
- Branche analysée : la branche par défaut.
- Quota GitHub atteint en cours d'analyse : graphe partiel avec avertissement visible ; erreur si rien n'a pu être lu.
- Compteur de dépendances : dépendances uniques.
- Limite de débit : 10 analyses par heure et par client (rafale de 3), avec un écran dédié et un texte adapté.
- Bornes d'analyse : profondeur 10, 300 nœuds, 200 requêtes, 30 s, 4 analyses simultanées ; à ajuster à l'usage.
- L'adresse de la page de résultat contient le dépôt analysé.
- Thème sombre selon le système, sans bascule.
- Hébergement : Scaleway, à Paris, sur un serveur virtuel avec Docker Compose et Caddy, sans solution de repli ([ADR 0011](https://github.com/sbailleul/chara/blob/main/docs/adr/0011-hebergement-et-mise-en-production.md)). La conservation de secrets d'utilisateurs (résolution des limitations) reste à étudier dans son étape.

## Après la V1
Deux sujets sont décidés ; leur ordre ne l'est pas.

### Édition du graphe
Décidé : le graphe n'est pas en lecture seule à terme. Après la V1, qui reste en lecture seule, l'utilisateur pourra :
- modifier la disposition ;
- annoter un nœud (renommer, note, couleur, étiquette) ;
- ajouter ou retirer des nœuds et des liens ;
- modifier les données d'un nœud analysé.

Les modifications sont conservées dans le lien partagé, par stockage côté serveur, sans compte (décision antérieure à l'arrivée des comptes, à reconfirmer).

Pas encore cadré : le détail de l'édition (UX, contrat d'API, distinction entre donnée analysée et donnée modifiée, conflits entre éditeurs d'un même lien, qui peut modifier un lien, retour à l'analyse d'origine). Il reste à faire avec l'ux-designer et l'architecte. Suivi : issue « Éditer le graphe après la V1 ».

Conséquences déjà connues : le modèle de graphe et l'[ADR 0006](https://github.com/sbailleul/chara/blob/main/docs/adr/0006-preparer-les-instantanes.md) supposent un lien en lecture seule ; ils seront à revoir. « Le client n'envoie jamais le graphe » reste vrai pour le graphe analysé, mais pas pour la couche de modifications, que l'[ADR 0007](https://github.com/sbailleul/chara/blob/main/docs/adr/0007-rendu-du-graphe.md) place séparée du graphe analysé, avec des `id` dérivés. Rendu : ADR 0007, `@xyflow/react` et `elkjs`, qui a remplacé dagre.

### Résolution des limitations
Décidé :
- une limitation présente et pas déjà résolue peut être résolue en paramétrant la recherche ; pour un workflow sur un dépôt privé, en renseignant les identifiants d'une GitHub App ;
- la clé de la GitHub App est enregistrée durablement, chiffrée côté serveur ;
- les comptes utilisateurs, exclus de la V1, entrent donc dans cette étape ;
- la connexion passe par GitHub, avec tous les moyens que GitHub propose (à recenser par l'architecte ; certains reviennent à confier un jeton à chara ; l'ordre de livraison proposé dans #50 n'est pas décidé) ;
- quota épuisé : par défaut on attend l'heure de reprise ; l'utilisateur peut choisir d'utiliser un quota lié à une GitHub App, par exemple ; jamais sans son choix ;
- les résultats privés sont conservés ; eux et la clé de la GitHub App ne sont accessibles qu'au compte auteur ;
- si ce compte perd l'accès au dépôt sur GitHub, les résultats conservés sont masqués tant que l'accès manque, puis supprimés après un délai ; ils reviennent si l'accès revient avant (détection à trancher par l'architecte) ;
- un résultat obtenu avec des identifiants pour lire du privé n'est pas partageable ;
- l'étape a sa propre étude de sécurité, avant tout code.

Pas encore cadré : voir #50. Une alternative est à étudier sans être décidée : faire installer une GitHub App de chara, ce qui éviterait de détenir la clé de l'utilisateur ; la retenir reviendrait sur la décision d'enregistrer la clé.

Conséquences : « pas de compte » et « tout résultat est partageable » ne valent que pour la V1 ; les [ADR 0001](https://github.com/sbailleul/chara/blob/main/docs/adr/0001-socle-technique.md), [0004](https://github.com/sbailleul/chara/blob/main/docs/adr/0004-recuperation-github.md), [0005](https://github.com/sbailleul/chara/blob/main/docs/adr/0005-bornes-et-debit.md) et [0006](https://github.com/sbailleul/chara/blob/main/docs/adr/0006-preparer-les-instantanes.md) seront à revoir (persistance, authentification, cache commun à tous les visiteurs, partage).

## Questions ouvertes
- Combien de temps conserver un lien devenu modifiable après la V1 (90 jours fixes en V1) ?
- Quelle adresse de contact pour demander le retrait d'un lien (à fournir avant la mise en ligne) ?
- Combien de temps conserver un résultat privé, et qui le supprime, quand (#50) ?
- Après combien de temps sans accès au dépôt un résultat masqué est-il supprimé (#50) ?

## Découpage proposé
1. Analyse d'un dépôt et API du graphe (architecte, dev-back).
2. Exploration du graphe (ux-designer, dev-front).
3. Signalement des limitations (architecte, ux-designer, dev-back, dev-front), avant les filtres de l'exploration et avant les instantanés.
4. Instantanés et lien partageable (dev-back, dev-front).
