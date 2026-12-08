import { expect, test } from "vitest";

import { en, type Messages } from "./en.ts";
import { fr } from "./fr.ts";

/** Texts that are legitimately the same in both languages. */
const SAME_AS_ENGLISH: (keyof Messages)[] = [];

type Message = Messages[keyof Messages];

/** Every output of a message, for each value its parameter can take. */
const outputs = (message: Message): string[] =>
	typeof message === "string" ? [message] : [message("ok"), message("unavailable")];

const arity = (message: Message) => (typeof message === "string" ? null : message.length);

const keys = Object.keys(en) as (keyof Messages)[];

test.each(keys)("`%s` is not empty and takes the same parameters", (key) => {
	for (const text of [...outputs(en[key]), ...outputs(fr[key])]) expect(text.trim()).not.toBe("");
	// TypeScript accepts a function that drops a parameter of the reference.
	expect(arity(fr[key])).toBe(arity(en[key]));
});

test.each(keys.filter((key) => !SAME_AS_ENGLISH.includes(key)))("`%s` is translated", (key) => {
	expect(outputs(fr[key])).not.toEqual(outputs(en[key]));
});
