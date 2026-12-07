//! Lecture des workflows et des `action.yml` : seules les déclarations `uses:` intéressent.
//! Le YAML est hostile : budget d'analyse (ADR 0005 : profondeur 64, 20 000 nœuds,
//! 1 000 alias), rien n'est exécuté ni interpolé.

use std::collections::BTreeMap;

use serde::Deserialize;
use serde_saphyr::{Budget, Options};

use super::name::truncate_chars;
use super::reference::Level;

/// Longueur maximale d'un emplacement (`jobs.<id>.steps[n]`) : un identifiant de job est hostile.
const MAX_LOCATION: usize = 200;

#[derive(Debug, PartialEq, Eq)]
pub struct Declaration {
    pub location: String,
    pub level: Level,
    pub uses: String,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Parsed {
    pub name: Option<String>,
    pub declarations: Vec<Declaration>,
}

/// Le contenu n'est pas un YAML analysable dans le budget.
#[derive(Debug, PartialEq, Eq)]
pub struct ParseError;

#[derive(Deserialize)]
struct Step {
    uses: Option<String>,
}

#[derive(Deserialize)]
struct Job {
    uses: Option<String>,
    steps: Option<Vec<Step>>,
}

#[derive(Deserialize)]
struct Workflow {
    name: Option<String>,
    jobs: Option<BTreeMap<String, Job>>,
}

#[derive(Deserialize)]
struct Runs {
    using: Option<String>,
    image: Option<String>,
    steps: Option<Vec<Step>>,
}

#[derive(Deserialize)]
struct Action {
    name: Option<String>,
    runs: Option<Runs>,
}

fn options() -> Options {
    // `Options` et `Budget` sont `#[non_exhaustive]` : on part du défaut puis on resserre.
    let mut budget = Budget::default();
    budget.max_depth = 64;
    budget.max_nodes = 20_000;
    budget.max_aliases = 1_000;
    let mut options = Options::default();
    options.budget = Some(budget);
    options
}

fn location(text: String) -> String {
    truncate_chars(&text, MAX_LOCATION)
}

/// Lit un workflow : `jobs.<id>.uses` (appel) et `jobs.<id>.steps[n].uses`.
/// Les jobs sont lus par identifiant croissant : l'ordre ne dépend pas du fichier.
///
/// # Errors
/// [`ParseError`] si le YAML est invalide ou dépasse le budget.
pub fn workflow(bytes: &[u8]) -> Result<Parsed, ParseError> {
    let doc: Workflow =
        serde_saphyr::from_slice_with_options(bytes, options()).map_err(|_| ParseError)?;
    let mut declarations = Vec::new();
    for (id, job) in doc.jobs.unwrap_or_default() {
        if let Some(uses) = job.uses {
            declarations.push(Declaration {
                location: location(format!("jobs.{id}")),
                level: Level::Job,
                uses,
            });
        }
        for (index, step) in job.steps.unwrap_or_default().into_iter().enumerate() {
            if let Some(uses) = step.uses {
                declarations.push(Declaration {
                    location: location(format!("jobs.{id}.steps[{index}]")),
                    level: Level::Step,
                    uses,
                });
            }
        }
    }
    Ok(Parsed {
        name: doc.name,
        declarations,
    })
}

/// Lit une action : seules les actions `composite` (leurs étapes) et `docker` (leur image
/// `docker://`) ont des dépendances.
///
/// # Errors
/// [`ParseError`] si le YAML est invalide ou dépasse le budget.
pub fn action(bytes: &[u8]) -> Result<Parsed, ParseError> {
    let doc: Action =
        serde_saphyr::from_slice_with_options(bytes, options()).map_err(|_| ParseError)?;
    let mut declarations = Vec::new();
    if let Some(runs) = doc.runs {
        match runs.using.as_deref() {
            Some("composite") => {
                for (index, step) in runs.steps.unwrap_or_default().into_iter().enumerate() {
                    if let Some(uses) = step.uses {
                        declarations.push(Declaration {
                            location: format!("runs.steps[{index}]"),
                            level: Level::Step,
                            uses,
                        });
                    }
                }
            }
            Some("docker") => {
                if let Some(image) = runs.image.filter(|i| i.starts_with("docker://")) {
                    declarations.push(Declaration {
                        location: "runs.image".to_owned(),
                        level: Level::Step,
                        uses: image,
                    });
                }
            }
            _ => {}
        }
    }
    Ok(Parsed {
        name: doc.name,
        declarations,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workflow_collects_jobs_and_steps() {
        let yaml = br#"
name: CI
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: make
      - uses: ./.github/actions/setup
  call:
    uses: o/shared/.github/workflows/w.yml@v1
    with: { a: 1 }
"#;
        let parsed = workflow(yaml).unwrap();
        assert_eq!(parsed.name.as_deref(), Some("CI"));
        let got: Vec<_> = parsed
            .declarations
            .iter()
            .map(|d| (d.location.as_str(), d.level, d.uses.as_str()))
            .collect();
        assert_eq!(
            got,
            vec![
                ("jobs.build.steps[0]", Level::Step, "actions/checkout@v4"),
                (
                    "jobs.build.steps[2]",
                    Level::Step,
                    "./.github/actions/setup"
                ),
                (
                    "jobs.call",
                    Level::Job,
                    "o/shared/.github/workflows/w.yml@v1"
                ),
            ]
        );
    }

    #[test]
    fn workflow_without_jobs_has_no_declarations() {
        let parsed = workflow(b"name: x\non: push\n").unwrap();
        assert!(parsed.declarations.is_empty());
    }

    #[test]
    fn invalid_yaml_is_a_parse_error() {
        assert_eq!(workflow(b"jobs: [unclosed"), Err(ParseError));
        assert_eq!(workflow(&[0xff, 0xfe, 0x00]), Err(ParseError));
        assert_eq!(workflow(b"jobs:\n  a:\n    steps: nope\n"), Err(ParseError));
    }

    #[test]
    fn alias_bomb_is_refused_within_budget() {
        let mut yaml = String::from("a: &a [x, x, x, x, x, x, x, x, x]\n");
        let mut previous = 'a';
        for next in ['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm'] {
            let refs = format!("*{previous}, ").repeat(9);
            yaml.push_str(&format!("{next}: &{next} [{refs}]\n"));
            previous = next;
        }
        assert_eq!(workflow(yaml.as_bytes()), Err(ParseError));
    }

    #[test]
    fn more_than_a_thousand_aliases_are_refused() {
        // Assez d'ancres pour que ni le budget de nœuds ni le rapport alias/ancres de la
        // bibliothèque ne tranche : seule la borne de 1 000 alias sépare les deux cas.
        let document = |aliases: usize| {
            let anchors: String = (0..200).map(|i| format!("  - &a{i} x\n")).collect();
            let used: String = (0..aliases)
                .map(|i| format!("  - *a{}\n", i % 200))
                .collect();
            format!("anchors:\n{anchors}used:\n{used}")
        };
        assert!(workflow(document(1_000).as_bytes()).is_ok());
        assert_eq!(workflow(document(1_001).as_bytes()), Err(ParseError));
    }

    #[test]
    fn deep_nesting_is_refused() {
        let yaml = format!("{}1{}", "[".repeat(300), "]".repeat(300));
        assert_eq!(workflow(yaml.as_bytes()), Err(ParseError));
    }

    #[test]
    fn long_job_ids_are_truncated_in_locations() {
        let yaml = format!("jobs:\n  {}:\n    uses: o/r/w.yml@v1\n", "j".repeat(500));
        let parsed = workflow(yaml.as_bytes()).unwrap();
        assert_eq!(parsed.declarations[0].location.chars().count(), 201);
    }

    #[test]
    fn composite_action_steps_and_docker_image() {
        let composite = b"name: Setup\nruns:\n  using: composite\n  steps:\n    - run: x\n      shell: bash\n    - uses: o/r@v1\n";
        let parsed = action(composite).unwrap();
        assert_eq!(parsed.name.as_deref(), Some("Setup"));
        assert_eq!(parsed.declarations.len(), 1);
        assert_eq!(parsed.declarations[0].location, "runs.steps[1]");

        let docker = b"name: D\nruns:\n  using: docker\n  image: docker://alpine:3.20\n";
        assert_eq!(
            action(docker).unwrap().declarations[0].uses,
            "docker://alpine:3.20"
        );
        let dockerfile = b"runs:\n  using: docker\n  image: Dockerfile\n";
        assert!(action(dockerfile).unwrap().declarations.is_empty());
        let node = b"runs:\n  using: node24\n  main: index.js\n";
        assert!(action(node).unwrap().declarations.is_empty());
    }
}
