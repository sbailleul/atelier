import type { Messages } from "./en.ts";
import { pluralFor } from "./format.ts";

const { number, plural } = pluralFor("fr");

const tryAgain = "Réessayer";
const analyze = "Analyser";
const analyzeAnother = "Analyser un autre dépôt";
const failed = "Analyse impossible";
const reload = "Recharger la page";
const unavailable = "Instantané indisponible";
const linkKept = "Le lien n'est pas perdu : ";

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
			title: "Dépôt inaccessible",
			heading: (repo) => `Impossible de lire ${repo}`,
			message: () =>
				"Ce dépôt est inexistant ou privé. Vérifiez l'orthographe ; seuls les dépôts publics sont pris en charge.",
			action: analyze,
		},
		provider_access_denied: {
			title: "Accès refusé",
			heading: (repo) => `GitHub a refusé l'accès à ${repo}`,
			message: () => "Le dépôt n'a pas pu être lu. Vérifiez l'adresse ou analysez un autre dépôt.",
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

	couldNotAnalyze: (count) =>
		plural(count, {
			one: (n) =>
				`${n} élément n'a pas pu être analysé. S'il a un nœud, il est signalé dans le graphe et la liste.`,
			other: (n) =>
				`${n} éléments n'ont pas pu être analysés. Ceux qui ont un nœud sont signalés dans le graphe et la liste.`,
		}),
	notAnalyzedAndMore: (count) =>
		plural(count, {
			one: (n) => `${n} élément n'a pas été analysé et d'autres peuvent manquer.`,
			other: (n) => `${n} éléments n'ont pas été analysés et d'autres peuvent manquer.`,
		}),
	referencesMayBeMissing: "D'autres références peuvent manquer.",
	newAnalysisAfter: (time) => `Nouvelle analyse possible après ${time}.`,
	nodeLimit: "Nombre maximal de nœuds atteint",
	edgeLimit: "Nombre maximal de liens atteint",
	entrypointLimit: "Nombre maximal de workflows atteint",
	otherLimit: "Autre limite d'analyse atteinte",
	limitationNodes: (limitation, nodes) => `${limitation} : ${nodes}`,
	leftOut: (count) =>
		plural(count, {
			one: (n) => `Omis, sans nœud : ${n} élément`,
			other: (n) => `Omis, sans nœud : ${n} éléments`,
		}),
	leftOutAtLeast: (count) =>
		plural(count, {
			one: (n) => `Omis, sans nœud : au moins ${n} élément`,
			other: (n) => `Omis, sans nœud : au moins ${n} éléments`,
		}),

	listTitle: "Workflows",
	directDependencies: (count) =>
		plural(count, {
			one: (n) => `${n} dépendance directe`,
			other: (n) => `${n} dépendances directes`,
		}),
	directDependenciesShown: (count) =>
		plural(count, {
			one: (n) => `${n} dépendance directe affichée`,
			other: (n) => `${n} dépendances directes affichées`,
		}),
	entryPoint: "Point d'entrée",
	types: {
		reusableWorkflow: "Workflow réutilisable",
		action: "Action",
		localAction: "Action locale",
		containerImage: "Image de conteneur",
		unknownType: "Type inconnu",
		other: "Autre",
	},
	origins: {
		external: "dépôt externe",
		local: "local au dépôt",
	},
	statuses: {
		repository_not_found: "Dépôt inaccessible",
		ref_not_found: "Version introuvable",
		file_not_found: "Fichier introuvable",
		access_denied: "Accès refusé par GitHub",
		unreadable: "Illisible",
		invalid_reference: "Référence non reconnue",
		quota_exhausted: "Non analysé : quota GitHub",
		depth_limit: "Non analysé : profondeur maximale",
		request_limit: "Non analysé : nombre maximal de requêtes",
		timeout: "Non analysé : durée maximale",
		unknown: "Non analysé",
		containerImage: "Contenu non analysé : image de conteneur",
		omitted: "Dépendances omises",
	},
	cycleAbove: "Cycle : déjà présent plus haut",
	dependenciesShownAbove: "Dépendances déjà détaillées plus haut",
	unlinkedTitle: "Dépendances sans lien affiché",

	nodeDetails: "Détail du nœud",
	nodeDetailsOf: (name) => `Détail du nœud : ${name}`,
	requestedVersion: (ref) => `Version demandée : ${ref}`,
	analyzedSentence: "Analysé.",
	imageSentence: "Contenu non analysé : image de conteneur.",
	notAnalyzedSentence: (cause) => `Non analysé : ${cause}.`,
	causes: {
		repository_not_found: "dépôt inaccessible (inexistant ou privé)",
		ref_not_found: "version introuvable dans le dépôt",
		file_not_found: "fichier introuvable dans le dépôt",
		access_denied: "accès refusé par GitHub",
		unreadable: "fichier illisible",
		parse_error: "YAML invalide",
		file_too_large: "fichier trop volumineux",
		invalid_reference: "référence non reconnue",
		depth_limit: "profondeur maximale atteinte",
		request_limit: "nombre maximal de requêtes atteint",
		timeout: "durée maximale dépassée",
		quota_exhausted: "quota GitHub atteint",
		unknown: "cause inconnue",
	},
	partOfCycle: "Fait partie d'un cycle",
	calledBy: "Appelé par :",
	calls: "Appelle :",
	noRelation: "aucun",
	noneShown: "aucun affiché",
	unknownRelation: "inconnu",
	omittedSentence:
		"Certaines dépendances de ce nœud sont omises : une limite d'analyse a été atteinte.",
	assumedLink: (name) => `${name} (supposé)`,
	missingLinks: "D'autres liens peuvent manquer.",
	openOnGithub: "Ouvrir sur GitHub (nouvel onglet)",
	stateAnalyzed: "analysé",
	stateOmitted: "analysé, dépendances omises",
	stateImage: "contenu non analysé : image de conteneur",
	stateNotAnalyzed: (cause) => `non analysé : ${cause}`,
	announceSelected: (name, state) => `${name} sélectionné, ${state}.`,

	searchToggle: "Rechercher et filtrer",
	searchArrowsHelp: "Flèches haut et bas pour parcourir les résultats.",
	searchLabel: "Rechercher un nœud",
	searchHelp: "Nom, dépôt, chemin ou version.",
	typeFilter: "Type de nœud",
	allTypes: "Tous les types",
	limitedOnly: "Seulement les nœuds avec une limitation",
	clearSearch: "Effacer la recherche",
	searchResults: "Résultats de la recherche",
	searchCount: (count) =>
		plural(count, { one: (n) => `${n} nœud trouvé`, other: (n) => `${n} nœuds trouvés` }),
	noSearchResult: "Aucun nœud ne correspond.",

	tabGraph: "Graphe",
	tabGraphReady: "Graphe · prêt",
	tabList: "Liste",
	showList: "Voir la liste",
	showInList: "Voir dans la liste",
	graphName: (repo, workflows, dependencies) =>
		`Graphe des dépendances de ${repo} : ${workflows}, ${dependencies}. La vue Liste présente le même contenu.`,
	workflowType: "Workflow",
	reusableShort: "réutilisable",
	nodeName: (type, name) => `${type} ${name}`,
	nodeVersion: (ref) => `version ${ref}`,
	nodeEntryPoint: "point d'entrée",
	calledByNodes: (count) =>
		plural(count, { one: (n) => `appelé par ${n} nœud`, other: (n) => `appelé par ${n} nœuds` }),
	cycleSelf: "Cycle : se rappelle lui-même",
	zoomIn: "Zoom +",
	zoomOut: "Zoom −",
	fit: "Ajuster",
	moveLeft: "Déplacer à gauche",
	moveUp: "Déplacer vers le haut",
	moveDown: "Déplacer vers le bas",
	moveRight: "Déplacer à droite",
	touchHelp:
		"Un doigt fait défiler la page. Deux doigts déplacent et zooment le graphe ; les boutons font la même chose.",
	legend:
		"Légende : trait plein = appelle (workflow réutilisable) · trait pointillé = utilise (action) · contour épais = point d'entrée · contour tireté et triangle « ! » = non analysé · rond « … » = dépendances omises · contour pointillé = image de conteneur.",
	noSelection: "Sélectionnez un nœud (clic ou Entrée) pour voir son détail.",

	preparingGraph: "Préparation du graphe…",
	nodeCount: (count) => plural(count, { one: (n) => `${n} nœud`, other: (n) => `${n} nœuds` }),
	linkCount: (count) => plural(count, { one: (n) => `${n} lien`, other: (n) => `${n} liens` }),
	layoutVolume: (nodes, links) => `${nodes} et ${links} à placer.`,
	slowLayout: "C'est plus long que prévu. La liste est déjà complète.",
	graphFailed: "Le graphe n'a pas pu être dessiné. La liste est complète.",
	announcePreparing: "Préparation du graphe. La liste est disponible.",
	announceStillPreparing: "Le graphe est toujours en préparation. La liste est disponible.",
	announceGraphReady: "Graphe prêt.",

	thirdPartyNotices: "Licences tierces (en anglais, nouvel onglet)",

	announceStart: (repo) => `Analyse de ${repo} en cours.`,
	announceComplete: (counts, partial) =>
		`Analyse terminée : ${counts.join(", ")}.${partial ? " Résultat partiel." : ""}`,
	announceFailed: (title) => `L'analyse a échoué : ${title}.`,

	snapshotTitle: "Instantané",
	snapshotMessage: (date, time, expiry) =>
		`Analyse du ${date} à ${time}. Ce résultat est figé : le dépôt a pu changer depuis. Toute personne qui a ce lien peut le voir. Disponible jusqu'au ${expiry}.`,
	analyzeNow: "Analyser l'état actuel de ce dépôt",
	removalContact: (email) => `Demander le retrait : ${email}`,
	removalSubject: "Demande de retrait d'un instantané",
	snapshotDocumentTitle: (repo) => `${repo}, instantané`,
	snapshotPartialDocumentTitle: (repo) => `${repo}, instantané partiel`,
	snapshotLoadingTitle: "Chargement de l'instantané",
	snapshotLoadingMessage: "Vérification de l'instantané… Cela peut prendre jusqu'à 30 secondes.",
	snapshotNoScript: "JavaScript est nécessaire pour afficher un instantané.",
	snapshotErrors: {
		not_found: {
			title: "Instantané introuvable",
			heading: "Ce lien ne mène à aucun instantané",
			message: () =>
				"Aucun instantané n'est disponible à cette adresse. Vérifiez qu'elle est entière.",
			action: "Analyser un dépôt",
		},
		unavailable: {
			title: unavailable,
			heading: "Impossible de vérifier l'instantané pour le moment",
			message: ({ time }) =>
				`Nous ne pouvons pas vérifier que les dépôts qu'il montre sont toujours publics. ${linkKept}${
					time ? `réessayez après ${time} (heure locale).` : "réessayez plus tard."
				}`,
			action: tryAgain,
		},
		limited: {
			title: "Limite de consultation atteinte",
			heading: "Patientez avant d'ouvrir cet instantané",
			message: ({ time }) =>
				`Trop d'instantanés ont été consultés depuis votre connexion. ${linkKept}${
					time ? `réessayez après ${time} (heure locale).` : "réessayez plus tard."
				}`,
			action: tryAgain,
		},
		failed: {
			title: unavailable,
			heading: "Impossible d'afficher l'instantané",
			message: () =>
				"Le service n'a pas répondu comme prévu. Le lien reste le même : réessayez dans quelques instants.",
			action: tryAgain,
		},
	},
	announceSnapshot: (counts, partial) =>
		`Instantané affiché : ${counts.join(", ")}.${partial ? " Résultat partiel." : ""}`,

	shareToggle: "Partager",
	shareConditions: (days) =>
		`Toute personne qui a le lien pourra voir ce résultat, sans compte, pendant ${days} jours et tant que les dépôts lus restent publics. Vous ne pourrez pas le supprimer.`,
	sharePartial: "Le lien montrera ce résultat partiel tel quel.",
	shareCreate: "Créer le lien",
	shareCreating: "Création du lien…",
	shareFieldLabel: "Lien de partage",
	shareCopy: "Copier le lien",
	shareCopied: "Lien copié.",
	shareCopyFailed: "Copie impossible. Le lien est sélectionné : copiez-le à la main.",
	shareReminder: (expiry) =>
		`Visible par toute personne qui a ce lien. Disponible jusqu'au ${expiry}, tant que les dépôts lus restent publics.`,
	shareOpen: "Ouvrir l'instantané (nouvel onglet)",
	shareErrors: {
		error: {
			title: "Le lien n'a pas été créé",
			message: () => "Réessayez dans quelques instants. Le résultat reste affiché.",
			action: tryAgain,
		},
		limited: {
			title: "Limite de liens atteinte",
			message: ({ time }) =>
				time ? `Vous pourrez créer un lien après ${time} (heure locale).` : "Réessayez plus tard.",
			action: tryAgain,
		},
		stale: {
			title: "Ce résultat ne peut plus être partagé",
			message: () =>
				"Le service ne le garde qu'un temps limité. Relancez l'analyse, puis créez le lien : le résultat peut différer, et la relance compte dans la limite d'analyses.",
			action: "Relancer l'analyse",
		},
		full: {
			title: "Aucun nouveau lien pour le moment",
			message: () =>
				"Le service n'a plus de place pour de nouveaux liens. Les liens existants fonctionnent toujours.",
			action: tryAgain,
		},
	},
	announceSharing: "Création du lien en cours.",
	announceShared: "Lien prêt.",
};
