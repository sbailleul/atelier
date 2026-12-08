/** Accepted forms of a repository (ADR 0004). Same rules as the back, which stays the authority. */
const PREFIX = "https://github.com/";
const MAX_URL_CHARS = 200;
const OWNER = /^[A-Za-z0-9-]{1,39}$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

export type UrlError = "invalid_repository_url" | "unsupported_host";

export type ParsedUrl = { repo: string } | { error: UrlError };

export const repositoryUrl = (repo: string) => `${PREFIX}${repo}`;

/** `owner/repo`, without its optional trailing `/` and `.git`; null for anything else. */
export function parseRepoName(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const name = value.replace(/\/$/, "").replace(/\.git$/, "");
	const [owner = "", repo = "", ...rest] = name.split("/");
	if (rest.length > 0 || !OWNER.test(owner) || !REPO.test(repo)) return null;
	return repo === "." || repo === ".." ? null : name;
}

/** The address typed by the visitor: only `owner/repo` is kept, the URL itself is never called. */
export function parseRepositoryUrl(input: string): ParsedUrl {
	const url = input.trim();
	if (url.length > MAX_URL_CHARS) return { error: "invalid_repository_url" };
	if (!url.startsWith(PREFIX)) return { error: classify(url) };
	const repo = parseRepoName(url.slice(PREFIX.length));
	return repo ? { repo } : { error: "invalid_repository_url" };
}

function classify(input: string): UrlError {
	if (!input.startsWith("https://") || !URL.canParse(input)) return "invalid_repository_url";
	const { username, password, hostname } = new URL(input);
	const other = hostname !== "github.com" && hostname !== "www.github.com";
	return !username && !password && other ? "unsupported_host" : "invalid_repository_url";
}
