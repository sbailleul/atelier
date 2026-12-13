import { expect, test, vi } from "vitest";

import { parseContactEmail, warnWithoutContact } from "./snapshot-contact.ts";

test.each([
	["removal@example.test", "removal@example.test"],
	["  removal@example.test \n", "removal@example.test"],
	["first.last+tag@mail.example.test", "first.last+tag@mail.example.test"],
])("accepts %j", (value, email) => {
	expect(parseContactEmail(value)).toBe(email);
});

test.each([
	undefined,
	"",
	"   ",
	"no-at-sign",
	"a@b",
	"a@example.test?bcc=other@example.test",
	"a@example.test&body=x",
	"a b@example.test",
	"a@example.test,b@example.test",
	'"a"@example.test',
	"<a@example.test>",
])("refuses %j: nothing is shown", (value) => {
	expect(parseContactEmail(value)).toBeUndefined();
});

test("warns at startup when nothing is configured, without writing the value", () => {
	const warn = vi.fn<(message: string) => void>();
	warnWithoutContact(undefined, warn);
	warnWithoutContact("", warn);
	warnWithoutContact("not an address, private", warn);
	expect(warn).toHaveBeenCalledTimes(3);
	expect(warn.mock.calls[0]![0]).toContain("is not set");
	expect(warn.mock.calls[2]![0]).toContain("not a valid address");
	expect(JSON.stringify(warn.mock.calls)).not.toContain("private");
});

test("stays silent when an address is configured", () => {
	const warn = vi.fn<(message: string) => void>();
	warnWithoutContact("removal@example.test", warn);
	expect(warn).not.toHaveBeenCalled();
});
