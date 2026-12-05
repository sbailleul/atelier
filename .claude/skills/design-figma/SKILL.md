---
name: design-figma
description: Designs modernes dans Figma et passation aux développeurs. À utiliser pour toute maquette ou tout design system.
---

# Design Figma

Avant d'agir, charge le guide officiel avec `get_figma_skill` :
- `skill://figma/figma-use/SKILL.md` avant tout `use_figma`
- `skill://figma/figma-create-new-file/SKILL.md` avant `create_new_file`
- `skill://figma/figma-generate-design/SKILL.md` pour un écran
- `skill://figma/figma-generate-library/SKILL.md` pour le design system

## Qualité
- Variables pour couleurs, espacements, rayons et typographie ; thèmes clair et sombre.
- Auto layout partout ; composants avec variantes (défaut, survol, focus, désactivé, erreur).
- Mobile d'abord, puis desktop. Contraste et cibles tactiles WCAG 2.2 AA.
- États vide, chargement, erreur et succès pour chaque écran.

## Passation
Nomme les variables Figma comme les jetons Tailwind v4 (`--color-*`, `--radius-*`) pour une reprise directe dans `@theme`.

Pour chaque feature, écris `docs/design/<issue>-<slug>.md` : lien Figma par écran, jetons, composants et variantes, comportements, textes, critères d'accessibilité, scénarios à couvrir par les tests UI.

Ne supprime ni ne partage aucun fichier Figma existant.
