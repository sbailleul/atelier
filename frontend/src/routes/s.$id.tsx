import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { isPartial } from "../analysis/contract.ts";
import { parseRepoName } from "../analysis/repository.ts";
import { failureKind, isSnapshotId } from "../analysis/snapshot.ts";
import { type ReadSnapshot, useSnapshot } from "../analysis/use-snapshot.ts";
import { useVisit } from "../analysis/visit.tsx";
import { AnotherRepositoryLink } from "../components/another-repository-link.tsx";
import { announcedCounts, ResultPage } from "../components/result-page.tsx";
import { AnalyzeNowLink, RemovalContact } from "../components/snapshot-actions.tsx";
import { SnapshotFailurePage } from "../components/snapshot-failure-page.tsx";
import { SnapshotPendingPage } from "../components/snapshot-pending-page.tsx";
import { LINK } from "../components/ui.tsx";
import { useAnnounce } from "../i18n/announcer.tsx";
import { useI18n } from "../i18n/context.tsx";
import { readSnapshot } from "../server/snapshot.ts";

/**
 * No loader: the snapshot is asked by the browser once the page is shown, so that neither server
 * rendering, a robot without JavaScript nor a link preview consumes anything (ADR 0009). The link
 * is the only protection of the snapshot: the page is not indexed and sends no referrer.
 */
export const Route = createFileRoute("/s/$id")({
	head: () => ({
		meta: [
			{ name: "robots", content: "noindex" },
			{ name: "referrer", content: "no-referrer" },
		],
	}),
	headers: () => ({ "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" }),
	component: SnapshotRoute,
});

const read: ReadSnapshot = (id, signal) => readSnapshot({ data: id, signal });

function SnapshotRoute() {
	const { id } = Route.useParams();
	// A malformed identifier is a link that leads nowhere: no call.
	return isSnapshotId(id) ? (
		<SnapshotView key={id} id={id} />
	) : (
		<SnapshotFailurePage kind="not_found" />
	);
}

function SnapshotView({ id }: { id: string }) {
	const visit = useVisit();
	const announce = useAnnounce();
	const { t } = useI18n();
	const { answer, retry } = useSnapshot(id, read);
	const heading = useRef<HTMLHeadingElement>(null);
	const waited = useRef(false);

	// Read through a ref: a change of language is announced by the header only.
	const messages = useRef(t);
	useEffect(() => {
		messages.current = t;
	}, [t]);

	useEffect(() => {
		const texts = messages.current;
		if (!answer) {
			waited.current = true;
			announce(texts.snapshotLoadingTitle);
			return;
		}
		const { result } = answer;
		announce(
			result.ok
				? texts.announceSnapshot(
						announcedCounts(texts, result.snapshot.graph),
						isPartial(result.snapshot.graph),
					)
				: texts.snapshotErrors[failureKind(result.failure)].title,
		);
		// The focus only moves when the answer arrives under the eyes of the visitor.
		if (waited.current) heading.current?.focus();
		waited.current = false;
	}, [answer, announce]);

	useEffect(() => () => announce(""), [announce]);

	if (!answer) return <SnapshotPendingPage />;
	const { result, receivedAt } = answer;
	if (!result.ok) {
		return (
			<SnapshotFailurePage
				kind={failureKind(result.failure)}
				retryAfter={result.failure.retryAfter}
				receivedAt={receivedAt}
				onRetry={retry}
				headingRef={heading}
			/>
		);
	}
	const { snapshot, contactEmail } = result;
	const repo = parseRepoName(snapshot.graph.source.name);
	return (
		<ResultPage
			analysis={snapshot.graph}
			headingRef={heading}
			homeLink={<AnotherRepositoryLink className={LINK} />}
			initialView={visit.view()}
			onViewChange={visit.show}
			snapshot={{
				expiresAt: snapshot.expiresAt,
				analyzeNow: repo ? <AnalyzeNowLink repo={repo} /> : null,
				removal: contactEmail ? (
					<RemovalContact email={contactEmail} address={`${window.location.origin}/s/${id}`} />
				) : undefined,
			}}
		/>
	);
}
