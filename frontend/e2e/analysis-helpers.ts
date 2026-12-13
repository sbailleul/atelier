import { type APIRequestContext, expect, type Page } from "@playwright/test";

// A copy of the port of `fake-backend.ts`: importing that file would start the server.
const FAKE = "http://127.0.0.1:4599";

/** A repository of its own for each test: `<scenario>/<random>`. */
export const repoFor = (scenario: string) => `${scenario}/${crypto.randomUUID().slice(0, 8)}`;

/**
 * An identifier of a snapshot of its own for each test: the fake back reads the scenario in its
 * first four characters (see `fake-backend.ts`).
 */
export const snapshotIdFor = (scenario: string) =>
	`${scenario}${crypto.randomUUID().replaceAll("-", "").slice(0, 28)}`;

/** The repository the snapshot of `snapshotIdFor` shows. */
export const snapshotRepo = (id: string) => `snapshot-${id.slice(4, 12)}/example-repo`;

export const urlOf = (repo: string) => `https://github.com/${repo}`;

/** What the back received for `repo`: the headers of each call. */
export async function backCalls(request: APIRequestContext, repo: string) {
	const response = await request.get(`${FAKE}/control/calls?repo=${repo}`);
	return (await response.json()) as Record<string, string>[];
}

export const expectBackCalls = (request: APIRequestContext, repo: string, count: number) =>
	expect.poll(async () => (await backCalls(request, repo)).length).toBe(count);

export const release = (request: APIRequestContext, repo: string) =>
	request.get(`${FAKE}/control/release?repo=${repo}`);

export const field = (page: Page) => page.getByRole("textbox");

export const heading = (page: Page) => page.getByRole("heading", { level: 1 });

export const announcement = (page: Page) => page.locator("[data-announcer]");
