# 0006 — Préparer les instantanés partageables

Suite : l'[ADR 0009](0009-instantanes-partageables.md) tranche les points laissés ouverts ici et amende « l'afficher ne demande aucun appel à GitHub » : montrer un instantané demande de vérifier que les dépôts lus sont toujours publics.

## Contexte
L'issue #10 demandera un lien qui réaffiche le même graphe, sans compte, non modifiable. La durée de conservation est une question ouverte. Rien n'est stocké durablement dans l'issue #8.

## Décision
À respecter dès l'issue #8 :
- le graphe est autonome : l'afficher ne demande aucun appel à GitHub ;
- il porte `schemaVersion`, `generatedAt`, la source et les SHA réellement lus ;
- il est borné (ADR 0005), donc stockable tel quel ;
- les problèmes et la troncature font partie du document ;
- il ne contient ni jeton, ni adresse de client, ni donnée sur le demandeur.

Contraintes pour l'issue #10 :
- **Le client n'envoie jamais le graphe à enregistrer.** Sinon le service héberge du contenu arbitraire présenté comme une analyse. Le back conserve temporairement le résultat, et une future réponse d'analyse portera un `analysisId` (ajout compatible) que la création d'instantané référencera.
- L'adresse `/analyze?repo=…` ([ADR 0005](0005-bornes-et-debit.md)) n'est pas un lien d'instantané : elle montre un résultat récent du dépôt, qui change. Son cache de 5 minutes, qui écarte les graphes coupés par quota ou délai, ne tient pas lieu de la conservation temporaire ci-dessus.
- Relancer l'analyse à partir des SHA racine ne suffit pas : une ref externe mobile (`@v4`) peut avoir changé.
- Identifiant aléatoire d'au moins 128 bits ; ni liste ni énumération.
- Lecture seule, relue selon sa `schemaVersion`.

Non décidé, pour un ADR de l'issue #10 : stockage, durée de conservation, suppression (expiration seule ou jeton de suppression), limite de débit à la création, retrait sur demande.

## Conséquences
Aucun endpoint ni stockage ajouté maintenant. L'issue #10 introduira la première persistance, que l'ADR 0001 écartait jusque-là.
