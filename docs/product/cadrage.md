# Cadrage produit — visualiseur de dépendances

Statut : proposition à valider.

## Vision
Des outils pour visualiser tout type de dépendances, techniques et fonctionnelles : workflows GitHub réutilisables, appels entre API, dépendances fonctionnelles, etc.

## Public
Développeurs, grand public.

## V1 : un seul parcours
Comprendre l'ensemble des workflows GitHub d'un dépôt.

1. L'utilisateur saisit l'URL d'un dépôt.
2. Le service analyse ses workflows et les dépendances réutilisables (workflows et actions).
3. L'utilisateur explore le graphe : zoom, recherche, filtres, détail d'un nœud.
4. Il copie un lien partageable.

Décidé : source = workflows GitHub ; usage premier = comprendre l'ensemble ; pas de compte ; lien partageable.

## Critères d'acceptation proposés
- Un dépôt public avec workflows réutilisables produit un graphe de ses dépendances directes et transitives.
- Les références vers d'autres dépôts publics apparaissent avec leur version (`@ref`).
- Une référence illisible ou introuvable est signalée sans faire échouer le graphe ; un cycle ne bloque pas l'analyse.
- Dépôt introuvable, sans workflow ou quota GitHub atteint : message clair.
- Le lien partageable réaffiche le même graphe.
- Utilisable au clavier, avec une vue en liste équivalente au graphe (WCAG 2.2 AA).

## Hypothèses à confirmer
- Dépôts **publics uniquement** (le privé demanderait une connexion GitHub).
- Analyse limitée aux dépendances déclarées dans les YAML, sans exécution de code.
- Le lien désigne un instantané, non modifiable.

## Hors périmètre V1
Autres sources (API, dépendances fonctionnelles), analyse d'impact, détection de problèmes, comptes, dépôts privés, édition du graphe.

## À prévoir malgré tout
- Le modèle de graphe (nœuds, liens typés) ne doit pas être propre à GitHub.
- Stockage des instantanés : durée de conservation et suppression à définir.
- Service public : limitation de débit, bornes sur la taille et la profondeur d'analyse.
- Quota de l'API GitHub.

## Questions ouvertes
- Nom du produit.
- Combien de temps conserver un lien partagé ?
- Où héberger le service ?

## Découpage proposé
1. Analyse d'un dépôt et API du graphe (architecte, dev-back).
2. Exploration du graphe (ux-designer, dev-front).
3. Instantanés et lien partageable (dev-back, dev-front).
