import { expect, test } from "vitest";

import { parseRepoName, parseRepositoryUrl } from "./repository.ts";

test.each([
	"https://github.com/o/r",
	"https://github.com/o/r/",
	"https://github.com/o/r.git",
	"https://github.com/o/r.git/",
	"  https://github.com/o/r  ",
])("accepts %j", (url) => {
	expect(parseRepositoryUrl(url)).toEqual({ repo: "o/r" });
});

test.each([
	"https://gitlab.com/o/r",
	"https://api.github.com/repos/o/r",
	"https://github.com.evil.test/o/r",
	"https://127.0.0.1/o/r",
])("%j is another host", (url) => {
	expect(parseRepositoryUrl(url)).toEqual({ error: "unsupported_host" });
});

test.each([
	"",
	"o/r",
	"github.com/o/r",
	"http://github.com/o/r",
	"https:gitlab.com/o/r",
	"https://GitHub.com/o/r",
	"https://www.github.com/o/r",
	"https://github.com:443/o/r",
	"https://user@github.com/o/r",
	"https://github.com@evil.test/o/r",
	"https://github.com/o",
	"https://github.com/o/r/tree/main",
	"https://github.com/o/r?x=1",
	"https://github.com/o/r#f",
	"https://github.com/o/..",
	"https://github.com/o/%2e%2e",
	"https://github.com/o/r//",
	`https://github.com/o/${"r".repeat(200)}`,
])("%j is not a repository address", (url) => {
	expect(parseRepositoryUrl(url)).toEqual({ error: "invalid_repository_url" });
});

test.each([
	["o/r", "o/r"],
	["o/r.git", "o/r"],
	["o/r/", "o/r"],
	["o/.github", "o/.github"],
	[`${"o".repeat(39)}/${"r".repeat(100)}`, `${"o".repeat(39)}/${"r".repeat(100)}`],
])("the parameter %j names %s", (value, name) => {
	expect(parseRepoName(value)).toBe(name);
});

test.each([
	undefined,
	42,
	["o/r", "o/r"],
	"",
	"o",
	"o/",
	"/r",
	"o/r/s",
	"o/.",
	"o/..",
	"o/.git",
	"o_o/r",
	"o/r r",
	`${"o".repeat(40)}/r`,
	`o/${"r".repeat(101)}`,
])("the parameter %j is invalid", (value) => {
	expect(parseRepoName(value)).toBeNull();
});
