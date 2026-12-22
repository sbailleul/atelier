import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { NodeBadge } from "./node-badge.tsx";

const body = (mark: "missing" | "omitted") =>
	/<(?:path|circle)[^>]*class="([^"]*badge-body[^"]*)"/.exec(
		renderToStaticMarkup(<NodeBadge mark={mark} className="size-5" />),
	)?.[1];

test("the circle of omitted dependencies is in the limit hue, the triangle stays in warning", () => {
	expect(body("omitted")).toContain("fill-limit");
	expect(body("omitted")).not.toContain("fill-warning");
	expect(body("missing")).toContain("fill-warning");
	expect(body("missing")).not.toContain("fill-limit");
});
