import { Link } from "@tanstack/react-router";

import { useI18n } from "../i18n/context.tsx";
import { documentTitle } from "../i18n/document-title.ts";

export function NotFoundPage() {
	const { t } = useI18n();
	return (
		<main className="mx-auto max-w-2xl px-4 py-16">
			<title>{documentTitle(t.notFoundTitle)}</title>
			<h1 className="text-3xl font-bold">{t.notFoundTitle}</h1>
			<p className="mt-4">
				<Link
					to="/"
					className="inline-block py-1 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
				>
					{t.notFoundHome}
				</Link>
			</p>
		</main>
	);
}
