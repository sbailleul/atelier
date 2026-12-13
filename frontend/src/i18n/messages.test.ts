import { expect, test } from "vitest";

import { en } from "./en.ts";
import { fr } from "./fr.ts";

/** Texts that are legitimately the same in both languages. */
const SAME_AS_ENGLISH = [
	"fieldPlaceholder",
	"listTitle",
	"types.action",
	"workflowType",
	"nodeName",
	"nodeVersion",
];

/** Values given to the parameters of a message, by its name: a new message needs its line. */
const SAMPLES: Record<string, unknown[][]> = {
	pendingDocumentTitle: [["o/r"]],
	partialDocumentTitle: [["o/r"]],
	resultSource: [["main", "1234567"]],
	analyzedOn: [["date", "time"]],
	workflows: [[0], [1], [2]],
	workflowsShown: [
		[0, 1],
		[1, 2],
	],
	dependencies: [[0], [1], [2]],
	dependenciesAtLeast: [[0], [1], [2]],
	notAnalyzed: [[0], [1], [2]],
	announceStart: [["o/r"]],
	announceComplete: [
		[["x"], false],
		[["x", "y"], true],
	],
	announceFailed: [["title"]],
	snapshotMessage: [["date", "time", "expiry"]],
	shareConditions: [[90]],
	shareReminder: [["Mar 10, 2027"]],
	removalContact: [["a@example.test"]],
	snapshotDocumentTitle: [["o/r"]],
	snapshotPartialDocumentTitle: [["o/r"]],
	announceSnapshot: [
		[["x"], false],
		[["x", "y"], true],
	],
	couldNotAnalyze: [[1], [2]],
	notAnalyzedAndMore: [[1], [2]],
	newAnalysisAfter: [["12:00"]],
	directDependencies: [[0], [1], [2]],
	directDependenciesShown: [[0], [1], [2]],
	limitationNodes: [["limitation", "nodes"]],
	leftOut: [[1], [2]],
	leftOutAtLeast: [[1000]],
	nodeDetailsOf: [["name"]],
	requestedVersion: [["v1"]],
	notAnalyzedSentence: [["cause"]],
	assumedLink: [["name"]],
	stateNotAnalyzed: [["cause"]],
	announceSelected: [["name", "state"]],
	graphName: [["o/r", "x", "y"]],
	nodeName: [["type", "name"]],
	nodeVersion: [["v1"]],
	calledByNodes: [[0], [1], [2]],
	searchCount: [[0], [1], [2]],
	nodeCount: [[0], [1], [2]],
	linkCount: [[0], [1], [2]],
	layoutVolume: [["x", "y"]],
	heading: [["o/r"]],
	message: [[{}], [{ time: "12:00", seconds: 1 }], [{ seconds: 10 }]],
};

type Message = string | ((...values: never[]) => string);

function flatten(tree: object, prefix = ""): [path: string, message: Message][] {
	return Object.entries(tree).flatMap(([key, value]: [string, Message | object]) =>
		typeof value === "object"
			? flatten(value, `${prefix}${key}.`)
			: [[`${prefix}${key}`, value] as [string, Message]],
	);
}

function outputs(path: string, message: Message): string[] {
	if (typeof message === "string") return [message];
	const samples = SAMPLES[path.split(".").at(-1)!];
	if (!samples) throw new Error(`No sample values for ${path}`);
	return samples.map((values) => (message as (...args: unknown[]) => string)(...values));
}

const english = flatten(en);
const french = new Map(flatten(fr));
const arity = (message: Message) => (typeof message === "string" ? null : message.length);

test("both dictionaries have the same messages", () => {
	expect([...french.keys()].toSorted()).toEqual(english.map(([path]) => path).toSorted());
});

test.each(english)("`%s` is not empty and takes the same parameters", (path, message) => {
	const translation = french.get(path)!;
	for (const text of [...outputs(path, message), ...outputs(path, translation)]) {
		expect(text.trim()).not.toBe("");
	}
	// TypeScript accepts a function that drops a parameter of the reference.
	expect(arity(translation)).toBe(arity(message));
});

test.each(english.filter(([path]) => !SAME_AS_ENGLISH.includes(path)))(
	"`%s` is translated",
	(path, message) => {
		expect(outputs(path, french.get(path)!)).not.toEqual(outputs(path, message));
	},
);

// A sample that no message uses any more hides that its test is gone.
test("every sample belongs to a message", () => {
	const names = new Set(english.map(([path]) => path.split(".").at(-1)));
	expect(Object.keys(SAMPLES).filter((name) => !names.has(name))).toEqual([]);
});

test("the sentences of the list and of the warning agree with their count", () => {
	expect([0, 1, 2].map(en.directDependencies)).toEqual([
		"0 direct dependencies",
		"1 direct dependency",
		"2 direct dependencies",
	]);
	expect([0, 1, 2].map(fr.directDependencies)).toEqual([
		"0 dépendance directe",
		"1 dépendance directe",
		"2 dépendances directes",
	]);
	expect([0, 1, 2].map(en.directDependenciesShown)).toEqual([
		"0 direct dependencies shown",
		"1 direct dependency shown",
		"2 direct dependencies shown",
	]);
	expect([0, 1, 2].map(fr.directDependenciesShown)).toEqual([
		"0 dépendance directe affichée",
		"1 dépendance directe affichée",
		"2 dépendances directes affichées",
	]);
	expect(en.notAnalyzedAndMore(1)).toBe("1 item was not analyzed and others may be missing.");
	// French groups thousands with a narrow no-break space.
	expect(fr.notAnalyzedAndMore(1200)).toBe(
		"1 200 éléments n'ont pas été analysés et d'autres peuvent manquer.",
	);
});

test("counts agree with each language at 0, 1 and 2", () => {
	expect([0, 1, 2].map(en.workflows)).toEqual(["0 workflows", "1 workflow", "2 workflows"]);
	expect([0, 1, 2].map(fr.workflows)).toEqual(["0 workflow", "1 workflow", "2 workflows"]);
	expect([0, 1, 2].map(en.notAnalyzed)).toEqual([
		"0 items not analyzed",
		"1 item not analyzed",
		"2 items not analyzed",
	]);
	expect([0, 1, 2].map(fr.dependencies)).toEqual([
		"0 dépendance unique",
		"1 dépendance unique",
		"2 dépendances uniques",
	]);
	expect(en.workflowsShown(1, 1)).toBe("1 of 1 workflow shown");
	expect(en.workflowsShown(100, 1200)).toBe("100 of 1,200 workflows shown");
	expect(fr.workflowsShown(100, 1200)).toBe("100 workflows affichés sur 1 200");
	expect(en.errors.busy.message({ seconds: 1 })).toBe("Try again in 1 second.");
	expect(fr.errors.busy.message({ seconds: 10 })).toBe("Réessayez dans 10 secondes.");
});
