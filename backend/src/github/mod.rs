//! Lecture des workflows GitHub : validation des noms, interprétation des références et du
//! YAML, et [`GithubSource`], qui fait de l'API GitHub une [`crate::graph::Source`]
//! ([ADR 0003](../../../docs/adr/0003-modele-de-graphe.md),
//! [ADR 0004](../../../docs/adr/0004-recuperation-github.md)).
//!
//! L'accès réseau est derrière le trait [`Repository`], implémenté en HTTP par [`GithubApi`].

mod client;
mod name;
mod reference;
mod source;
mod url;
mod yaml;

pub use client::{ClientError, GithubApi, GithubClient};
pub use name::RepoName;
pub use reference::{Level, Origin, resolve};
pub use source::{ApiError, GithubSource, PublicRepository, RepoInfo, Repository, RepositoryReply};
pub use url::{UrlError, parse_repository_url};
pub use yaml::{Declaration, ParseError, Parsed};
