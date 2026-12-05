import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { HealthPage } from "./health-page";

test("shows the API status", () => {
	expect(renderToStaticMarkup(<HealthPage status="ok" />)).toContain(
		"<p>API : ok</p>",
	);
});
