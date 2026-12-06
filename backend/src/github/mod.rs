//! Lecture des workflows GitHub : validation des noms, interprétation des références et du
//! YAML, et [`GithubSource`], qui fait de l'API GitHub une [`crate::graph::Source`]
//! ([ADR 0003](../../../docs/adr/0003-modele-de-graphe.md),
//! [ADR 0004](../../../docs/adr/0004-recuperation-github.md)).
//!
//! L'accès réseau est derrière le trait [`Repository`] ; son implémentation HTTP vient avec
//! la récupération GitHub (issue #8, tranche 2).

mod name;
mod reference;
mod source;
mod yaml;

pub use name::RepoName;
pub use reference::{Level, Origin, resolve};
pub use source::{ApiError, GithubSource, RepoInfo, Repository};
pub use yaml::{Declaration, ParseError, Parsed};
