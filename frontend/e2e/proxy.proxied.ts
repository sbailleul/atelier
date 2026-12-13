/**
 * Server with `CLIENT_IP_HEADER=X-Real-IP`, as behind Caddy (ADR 0011): the whole chain runs, from
 * the request to the header the fake back receives.
 */
import { expect, test } from "@playwright/test";

import { backCalls, heading, repoFor } from "./analysis-helpers.ts";
import { openHydrated } from "./helpers.ts";

const analyzeUrl = (repo: string) => `/analyze?repo=${repo}`;

test("sends the address the proxy wrote in the configured header", async ({ page, request }) => {
	await page.setExtraHTTPHeaders({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.9" });
	const repo = repoFor("ok");
	await page.goto(analyzeUrl(repo));
	await expect(heading(page)).toHaveText(repo);
	const [headers] = await backCalls(request, repo);
	expect(headers!["x-client-ip"]).toBe("203.0.113.7");
});

test("without the configured header, the address of the connection, not another header", async ({
	page,
	request,
}) => {
	await page.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.9" });
	const repo = repoFor("ok");
	await openHydrated(page, analyzeUrl(repo));
	await expect(heading(page)).toHaveText(repo);
	const [headers] = await backCalls(request, repo);
	expect(headers!["x-client-ip"]).toMatch(/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/);
});
