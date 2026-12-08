import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitepress";

const root = fileURLToPath(new URL("..", import.meta.url));

/** One sidebar entry per Markdown file, titled by its first heading. */
function pages(dir: string) {
  return readdirSync(`${root}/${dir}`)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => {
      const heading = /^# (.+)$/m.exec(readFileSync(`${root}/${dir}/${file}`, "utf8"));
      return { text: heading?.[1] ?? file, link: `/${dir}/${file.slice(0, -3)}` };
    });
}

// Static HTML files (API reference, diagrams) sit outside the VitePress router.
const external = { target: "_blank" };

export default defineConfig({
  lang: "fr-FR",
  title: "atelier",
  description: "Documentation du visualiseur de dépendances",
  base: process.env.DOCS_BASE ?? "/",
  srcExclude: ["node_modules/**"],
  // Documents quote placeholders such as <owner>: never read them as HTML.
  markdown: { html: false },
  themeConfig: {
    search: { provider: "local" },
    outline: { level: [2, 3], label: "Sur cette page" },
    socialLinks: [{ icon: "github", link: "https://github.com/sbailleul/atelier" }],
    nav: [
      { text: "Produit", link: "/product/cadrage" },
      { text: "Architecture", link: "/adr/0001-socle-technique" },
      { text: "API", link: "/api.html", ...external },
      // Added to the published site by the CI: absent from a local preview.
      { text: "Tests", link: "/tests/", ...external },
    ],
    sidebar: [
      { text: "Produit", items: pages("product") },
      { text: "Conception UX", items: pages("design") },
      { text: "Décisions d'architecture", items: pages("adr") },
      {
        text: "API et diagrammes",
        items: [
          { text: "Référence de l'API", link: "/api.html", ...external },
          ...readdirSync(`${root}/diagrams`)
            .filter((file) => file.endsWith(".html"))
            .map((file) => ({
              text: `Diagramme : ${file.slice(0, -5).replaceAll("-", " ")}`,
              link: `/diagrams/${file}`,
              ...external,
            })),
        ],
      },
      { text: "Qualité", items: [{ text: "Rapport de tests", link: "/tests/", ...external }] },
      { text: "Veille", items: pages("veille") },
    ],
  },
});
