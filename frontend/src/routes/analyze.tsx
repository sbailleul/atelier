import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { isPartial } from "../analysis/contract.ts";
import { parseRepoName } from "../analysis/repository.ts";
import type { CreateLink } from "../analysis/share.ts";
import { useVisit } from "../analysis/visit.tsx";
import { AnotherRepositoryLink } from "../components/another-repository-link.tsx";
import { errorKind, FailurePage } from "../components/failure-page.tsx";
import { PendingPage } from "../components/pending-page.tsx";
import { announcedCounts, ResultPage } from "../components/result-page.tsx";
import { BUTTON_LINK, LINK } from "../components/ui.tsx";
import { useAnnounce } from "../i18n/announcer.tsx";
import { useI18n } from "../i18n/context.tsx";
import { createSnapshot } from "../server/snapshot.ts";

const create: CreateLink = (analysisId, signal) => createSnapshot({ data: analysisId, signal });

/**
 * No loader: the analysis is asked by the browser once the page is shown (ADR 0005), so that
 * neither server rendering nor link preloading consumes anything.
 */
export const Route = createFileRoute("/analyze")({
	// A valid value is normalized (`.git`, trailing `/`), which the server turns into a redirect.
	// Anything else is kept as is: the address stays and the page says it is invalid.
	validateSearch: (search: Record<string, unknown>): { repo?: unknown } =>
		"repo" in search ? { repo: parseRepoName(search.repo) ?? search.repo } : {},
	component: Analyze,
});

function Analyze() {
	const repo = parseRepoName(Route.useSearch().repo);
	return repo ? <Analysis key={repo} repo={repo} /> : <InvalidAddress />;
}

function useSubmit(current?: string) {
	const visit = useVisit();
	const navigate = useNavigate();
	return (url: string, repo: string) => {
		visit.sent(url);
		visit.refresh(repo);
		// The same repository is analyzed again at the same address.
		if (repo !== current) void navigate({ to: "/analyze", search: { repo } });
	};
}

function InvalidAddress() {
	const submit = useSubmit();
	return <FailurePage kind="invalid_address" initialUrl="" onSubmit={submit} />;
}

function Analysis({ repo }: { repo: string }) {
	const visit = useVisit();
	const navigate = useNavigate();
	const submit = useSubmit(repo);
	const announce = useAnnounce();
	const { t } = useI18n();
	const outcome = useSyncExternalStore(
		visit.subscribe,
		() => visit.outcome(repo),
		() => undefined,
	);
	const heading = useRef<HTMLHeadingElement>(null);
	const waited = useRef(false);

	useEffect(() => {
		visit.sent(visit.urlOf(repo));
		return visit.watch(repo);
	}, [visit, repo]);

	// Read through a ref: a change of language is announced by the header only.
	const messages = useRef(t);
	useEffect(() => {
		messages.current = t;
	}, [t]);

	useEffect(() => {
		const texts = messages.current;
		if (!outcome) {
			waited.current = true;
			announce(texts.announceStart(repo));
			return;
		}
		const { result } = outcome;
		announce(
			result.ok
				? texts.announceComplete(
						announcedCounts(texts, result.analysis),
						isPartial(result.analysis),
					)
				: texts.announceFailed(texts.errors[errorKind(result.failure)].title),
		);
		// The focus only moves when the answer arrives under the eyes of the visitor.
		if (waited.current) heading.current?.focus();
		waited.current = false;
	}, [outcome, announce, repo]);

	useEffect(() => () => announce(""), [announce]);

	if (!outcome) {
		return <PendingPage repo={repo} onCancel={() => void navigate({ to: "/", replace: true })} />;
	}
	const { result, receivedAt } = outcome;
	if (result.ok) {
		return (
			<ResultPage
				analysis={result.analysis}
				// The expired result is replaced by a new analysis of the same repository.
				share={{ create, onRerun: () => visit.refresh(repo) }}
				headingRef={heading}
				homeLink={<AnotherRepositoryLink className={LINK} />}
				initialView={visit.view()}
				onViewChange={visit.show}
			/>
		);
	}
	return (
		<FailurePage
			kind={errorKind(result.failure)}
			repo={repo}
			retryAfter={result.failure.retryAfter}
			receivedAt={receivedAt}
			headingRef={heading}
			initialUrl={visit.urlOf(repo)}
			onSubmit={submit}
			onReload={() => window.location.reload()}
			anotherRepository={<AnotherRepositoryLink className={BUTTON_LINK} />}
		/>
	);
}
