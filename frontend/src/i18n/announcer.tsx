import { createContext, type ReactNode, use, useState } from "react";

import { useI18n } from "./context.tsx";

const AnnouncerContext = createContext<((text: string) => void) | null>(null);

/**
 * Live region of the analysis, present from the first render and kept across navigations, so that
 * screen readers pick up what is put in it. A message is dropped when the language changes.
 */
export function Announcer({ children }: { children: ReactNode }) {
	const { locale } = useI18n();
	const [message, setMessage] = useState({ text: "", locale });
	const [announce] = useState(
		() => (text: string) => setMessage((previous) => ({ ...previous, text })),
	);
	if (message.locale !== locale) setMessage({ text: "", locale });
	return (
		<AnnouncerContext value={announce}>
			{children}
			<p role="status" data-announcer className="sr-only">
				{message.text}
			</p>
		</AnnouncerContext>
	);
}

export function useAnnounce() {
	const announce = use(AnnouncerContext);
	if (!announce) throw new Error("useAnnounce needs an Announcer");
	return announce;
}
