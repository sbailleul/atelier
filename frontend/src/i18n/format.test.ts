import { expect, test } from "vitest";

import { formatDate, formatRetryTime, formatTime } from "./format.ts";

// Local dates, so that the expectations hold in any time zone.
const date = new Date(2026, 11, 5, 14, 5);

test("writes dates and times in the interface language", () => {
	expect(formatDate("en", date)).toBe("Dec 5, 2026");
	expect(formatDate("fr", date)).toBe("5 déc. 2026");
	expect(formatTime("en", date)).toMatch(/^2:05\sPM$/);
	expect(formatTime("fr", date)).toBe("14:05");
});

test("rounds the time to try again up to the minute", () => {
	const received = date.getTime();
	expect(formatRetryTime("fr", received, 60)).toBe("14:06");
	expect(formatRetryTime("fr", received, 61)).toBe("14:07");
	expect(formatRetryTime("en", received, 1)).toMatch(/^2:06\sPM$/);
});

test("adds the date when the time to try again is another day", () => {
	const late = new Date(2026, 11, 5, 23, 59).getTime();
	expect(formatRetryTime("fr", late, 120)).toContain("6 déc. 2026");
	expect(formatRetryTime("en", late, 120)).toContain("Dec 6, 2026");
	expect(formatRetryTime("en", late, 120)).toContain("12:01");
});
