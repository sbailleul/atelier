/** Shape of the messages of a link that is not created, shared by both dictionaries. */
import type { ShareFailureKind } from "../analysis/share.ts";
import type { Retry } from "./errors.ts";

export type ShareFailureText = {
	title: string;
	message: (retry: Retry) => string;
	action: string;
};

export type ShareFailureTexts = Record<ShareFailureKind, ShareFailureText>;
