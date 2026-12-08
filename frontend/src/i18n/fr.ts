import type { Messages } from "./en.ts";
import { pluralFor } from "./format.ts";

const { number, plural } = pluralFor("fr");

const tryAgain = "Réessayer";
const analyze = "Analyser";
const analyzeAnother = "Analyser un autre dépôt";
const failed = "Analyse impossible";
const reload = "Recharger la page";

export const fr: Messages = {
	languageGroup: "Langue",
	languageAnnouncement: "Langue : français.",
	notFoundTitle: "Page introuvable",
	notFoundHome: "Retour à l'accueil",
	crashTitle: "Une erreur est survenue",
	reloadPage: reload,

	homeTitle: "Comprendre les workflows d'un dépôt",
	homeIntro:
		"Saisissez l'URL d'un dépôt public pour voir ses workflows et les actions et workflows qu'ils réutilisent.",
	fieldLabel: "URL du dépôt GitHub",
	fieldHelp: "Dépôt public. Exemple : https://github.com/owner/repo",
	fieldPlaceholder: "https://github.com/…",
	analyze,
	noScript: "JavaScript est nécessaire pour analyser un dépôt.",
	fieldErrors: {
		invalid_repository_url: "Erreur : indiquez une URL de la forme https://github.com/owner/repo.",
		unsupported_host:
			"Erreur : seuls les dépôts github.com sont pris en charge. Indiquez une URL de la forme https://github.com/owner/repo.",
	},

	pendingTitle: "Analyse en cours",
	pendingMessage: "Lecture des workflows et des dépendances… Cela peut prendre quelques instants.",
	pendingDocumentTitle: (repo) => `Analyse de ${repo}`,
	cancel: "Annuler",
	errors: {
		invalid_address: {
			title: "Adresse invalide",
			heading: () => "Cette adresse ne désigne pas un dépôt",
			message: () => "Aucune analyse n'a été lancée. Saisissez l'URL d'un dépôt.",
			action: analyze,
		},
		repository_not_found: {
			title: "Dépôt introuvable",
			heading: (repo) => `Impossible de trouver ${repo}`,
			message: () => "Vérifiez l'orthographe. Les dépôts privés ne sont pas pris en charge.",
			action: analyze,
		},
		no_workflows: {
			title: "Aucun workflow",
			heading: (repo) => `${repo} ne contient aucun workflow`,
			message: () =>
				"Nous n'avons trouvé aucun fichier YAML dans .github/workflows sur la branche par défaut.",
			action: analyzeAnother,
		},
		rate_limited: {
			title: "Limite d'analyses atteinte",
			heading: () => "Patientez avant la prochaine analyse",
			message: ({ time }) =>
				`Le service permet 3 analyses à la suite, puis une toutes les 6 minutes. ${
					time ? `Réessayez après ${time} (heure locale).` : "Réessayez dans quelques minutes."
				}`,
			action: tryAgain,
		},
		provider_quota_exhausted: {
			title: "Quota GitHub atteint",
			heading: () => "L'analyse est momentanément indisponible",
			message: ({ time }) =>
				`La limite de requêtes vers GitHub est atteinte. ${
					time ? `Réessayez après ${time} (heure locale).` : "Réessayez plus tard."
				}`,
			action: tryAgain,
		},
		busy: {
			title: "Service occupé",
			heading: () => "Trop d'analyses sont en cours",
			message: ({ seconds }) =>
				seconds === undefined
					? "Réessayez dans quelques instants."
					: plural(seconds, {
							one: (n) => `Réessayez dans ${n} seconde.`,
							other: (n) => `Réessayez dans ${n} secondes.`,
						}),
			action: tryAgain,
		},
		analysis_timeout: {
			title: "Analyse trop longue",
			heading: () => "Rien n'a pu être lu à temps",
			message: () => "L'analyse s'est arrêtée après 30 secondes. Réessayez dans quelques instants.",
			action: tryAgain,
		},
		provider_error: {
			title: failed,
			heading: () => "GitHub a répondu de façon inattendue",
			message: () => "Le dépôt n'a pas pu être lu. Réessayez dans quelques instants.",
			action: tryAgain,
		},
		invalid_request: {
			title: failed,
			heading: () => "La demande n'a pas été comprise",
			message: () => "Rechargez la page, puis réessayez.",
			action: reload,
		},
		internal_error: {
			title: failed,
			heading: () => "Une erreur est survenue",
			message: () => "Le service a rencontré une erreur. Votre saisie est conservée.",
			action: tryAgain,
		},
		no_response: {
			title: failed,
			heading: () => "Le service ne répond pas",
			message: () => "Le service n'a pas répondu. Votre saisie est conservée.",
			action: tryAgain,
		},
	},

	partialTitle: "Résultat partiel",
	partialDocumentTitle: (repo) => `${repo}, résultat partiel`,
	resultSource: (branch, commit) => `Branche ${branch} · commit ${commit}`,
	analyzedOn: (date, time) => `Analyse du ${date} à ${time}`,
	analyzeAnother,
	workflows: (count) =>
		plural(count, { one: (n) => `${n} workflow`, other: (n) => `${n} workflows` }),
	workflowsShown: (shown, total) =>
		plural(total, {
			one: (n) => `${number(shown)} workflow affiché sur ${n}`,
			other: (n) => `${number(shown)} workflows affichés sur ${n}`,
		}),
	dependencies: (count) =>
		plural(count, {
			one: (n) => `${n} dépendance unique`,
			other: (n) => `${n} dépendances uniques`,
		}),
	dependenciesAtLeast: (count) =>
		plural(count, {
			one: (n) => `au moins ${n} dépendance unique`,
			other: (n) => `au moins ${n} dépendances uniques`,
		}),
	notAnalyzed: (count) =>
		plural(count, {
			one: (n) => `${n} élément non analysé`,
			other: (n) => `${n} éléments non analysés`,
		}),

	announceStart: (repo) => `Analyse de ${repo} en cours.`,
	announceComplete: (counts, partial) =>
		`Analyse terminée : ${counts.join(", ")}.${partial ? " Résultat partiel." : ""}`,
	announceFailed: (title) => `L'analyse a échoué : ${title}.`,
};
