// Gathers the non-Markdown documentation into public/, which VitePress copies as is.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, "public");
const redoc = dirname(createRequire(import.meta.url).resolve("redoc/package.json"));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, "diagrams"), join(out, "diagrams"), { recursive: true });
cpSync(join(root, "api/openapi.yaml"), join(out, "openapi.yaml"));
cpSync(join(redoc, "bundles/redoc.standalone.js"), join(out, "redoc.js"));
writeFileSync(
  join(out, "api.html"),
  `<!doctype html>
<html lang="fr">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Référence de l'API — atelier</title>
<body style="margin:0">
<redoc spec-url="openapi.yaml"></redoc>
<script type="module" src="redoc.js"></script>
</body>
</html>
`,
);
