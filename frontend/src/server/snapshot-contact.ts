/** Address to ask for the removal of a snapshot: configuration of the front, never in the repository. */

/** Plain addresses only: the value ends in a `mailto:` link and nothing else may slip in. */
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

export function parseContactEmail(value: string | undefined): string | undefined {
	const email = value?.trim();
	return email && EMAIL.test(email) ? email : undefined;
}

/** Read at each request, as the runtime may inject the environment late. */
export const snapshotContactEmail = () => parseContactEmail(process.env.SNAPSHOT_CONTACT_EMAIL);

/** At startup: the value itself is never written. */
export function warnWithoutContact(
	value = process.env.SNAPSHOT_CONTACT_EMAIL,
	warn: (message: string) => void = (message) => console.warn(message),
) {
	if (parseContactEmail(value)) return;
	warn(
		value?.trim()
			? "SNAPSHOT_CONTACT_EMAIL is not a valid address: snapshot pages show no removal contact."
			: "SNAPSHOT_CONTACT_EMAIL is not set: snapshot pages show no removal contact.",
	);
}
