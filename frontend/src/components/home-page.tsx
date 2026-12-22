import { useI18n } from "../i18n/context.tsx";
import { documentTitle } from "../i18n/document-title.ts";
import { RepositoryForm, type RepositoryFormProps } from "./repository-form.tsx";
import { Sky } from "./sky.tsx";
import { Screen } from "./ui.tsx";

export function HomePage(props: Pick<RepositoryFormProps, "initialUrl" | "onSubmit">) {
	const { t } = useI18n();
	return (
		<Screen>
			<title>{documentTitle(t.homeTitle)}</title>
			<Sky twinkle />
			<h1 className="text-2xl font-bold sm:text-4xl">{t.homeTitle}</h1>
			<p className="text-muted-foreground">{t.homeIntro}</p>
			<noscript>
				<p>{t.noScript}</p>
			</noscript>
			<RepositoryForm {...props} label={t.analyze} />
		</Screen>
	);
}
