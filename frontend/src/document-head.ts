/** Browser colours: the background of each theme, as in `styles.css` (checked by a test). */
export const BROWSER_COLORS = [
	{ name: "theme-color", content: "#070b18", media: "(prefers-color-scheme: dark)" },
	{ name: "theme-color", content: "#f5f8fd", media: "(prefers-color-scheme: light)" },
];

export const FAVICON_LINKS = [
	{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
	{ rel: "icon", href: "/favicon.ico", sizes: "48x48" },
	{ rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
];
