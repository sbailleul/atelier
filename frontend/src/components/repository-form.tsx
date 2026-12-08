import { type FormEvent, useId, useRef, useState } from "react";

import { parseRepositoryUrl, type UrlError } from "../analysis/repository.ts";
import { useI18n } from "../i18n/context.tsx";
import { BUTTON } from "./ui.tsx";

export type RepositoryFormProps = {
	initialUrl: string;
	/** `url` as typed, spaces removed, and the `owner/repo` it designates. */
	onSubmit: (url: string, repo: string) => void;
	label: string;
	/** Replaces the submission by another action of the button; Enter in the field still submits. */
	onAction?: () => void;
};

/** The only field of the application. A badly formed address stays here: no call, same page. */
export function RepositoryForm({ initialUrl, onSubmit, label, onAction }: RepositoryFormProps) {
	const { t } = useI18n();
	const id = useId();
	const input = useRef<HTMLInputElement>(null);
	const [error, setError] = useState<UrlError>();

	const submit = (event: FormEvent) => {
		event.preventDefault();
		const url = input.current?.value.trim() ?? "";
		const parsed = parseRepositoryUrl(url);
		if ("error" in parsed) {
			setError(parsed.error);
			input.current?.focus();
			return;
		}
		setError(undefined);
		onSubmit(url, parsed.repo);
	};

	return (
		<form noValidate onSubmit={submit} className="space-y-3">
			<div className="space-y-2">
				<label htmlFor={id} className="block font-semibold">
					{t.fieldLabel}
				</label>
				<p id={`${id}-help`} className="text-sm text-muted-foreground wrap-anywhere">
					{t.fieldHelp}
				</p>
				<input
					ref={input}
					id={id}
					type="url"
					defaultValue={initialUrl}
					placeholder={t.fieldPlaceholder}
					autoComplete="url"
					spellCheck={false}
					aria-invalid={error ? true : undefined}
					aria-describedby={error ? `${id}-help ${id}-error` : `${id}-help`}
					className="min-h-12 w-full rounded-md border border-input bg-card px-3 aria-invalid:border-2 aria-invalid:border-destructive"
				/>
				{error ? (
					<p id={`${id}-error`} className="text-sm text-destructive wrap-anywhere">
						{t.fieldErrors[error]}
					</p>
				) : null}
			</div>
			<button type={onAction ? "button" : "submit"} onClick={onAction} className={BUTTON}>
				{label}
			</button>
		</form>
	);
}
