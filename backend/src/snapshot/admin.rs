//! Retrait par l'exploitant (ADR 0009, « Retrait »). Ces fonctions travaillent sur le dossier,
//! sans index : l'exploitant les lance pendant que le service tourne, et le service constate
//! qu'un fichier a disparu à sa prochaine lecture ou purge.

use std::fs;
use std::io;
use std::path::Path;

use super::id::SnapshotId;
use super::store::{id_of_file_name, read_bounded};
use crate::github::RepoName;

/// Supprime un instantané. `false` : il n'existait pas.
///
/// # Errors
/// Erreur d'entrée-sortie autre qu'un fichier absent.
pub fn remove(dir: &Path, id: SnapshotId) -> io::Result<bool> {
    match fs::remove_file(dir.join(format!("{}.json", id.to_hex()))) {
        Ok(()) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

/// Ce qu'un retrait par dépôt a trouvé. Aucun identifiant : le compte suffit à l'exploitant.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Removal {
    /// Instantanés qui citent le dépôt.
    pub matched: usize,
    /// Parmi eux, ceux dont le fichier a été supprimé (0 en simulation).
    pub removed: usize,
    /// Parmi eux, ceux dont la suppression a échoué : le retrait continue, l'exploitant relance.
    pub failed: usize,
    /// Fichiers trop gros ou illisibles à la lecture : ils n'ont pas pu être examinés.
    ///
    /// Conduite à tenir : la commande n'affiche aucun identifiant, l'exploitant repère donc
    /// lui-même ces fichiers dans `SNAPSHOT_DIR` (ceux de plus de 2,25 Mio, ou qui ne sont pas
    /// du JSON) et supprime à la main ceux qui citent le dépôt. À défaut, le service les
    /// supprime 90 jours après leur dernière modification.
    pub unexamined: usize,
}

impl Removal {
    /// Vrai si rien n'est resté inexaminé ni en échec.
    #[must_use]
    pub fn is_complete(&self) -> bool {
        self.unexamined == 0 && self.failed == 0
    }
}

/// Retire tous les instantanés qui citent `repository`, sans distinction de casse : dépôt
/// analysé, dépendance vérifiée, simple mention dans le graphe, image ou déclaration invalide
/// qui le contient.
///
/// La recherche porte sur le texte entier du fichier, pas sur des champs choisis : elle ne
/// dépend pas du format du document, donc couvre aussi un fichier d'un `formatVersion` que
/// cette version ne lit pas. Une correspondance est bornée : le caractère qui précède et celui
/// qui suit n'appartiennent pas à `[A-Za-z0-9._-]`. `example-org/target-tools` et
/// `xexample-org/target` ne sont donc pas retirés, `ghcr.io/example-org/target:1` l'est. La
/// borne peut manquer un dépôt écrit `example-org/target.git` ou suivi d'un point final
/// (`target.`).
///
/// # Errors
/// Dossier illisible. Une suppression qui échoue n'arrête pas le parcours : elle est comptée
/// dans [`Removal::failed`].
pub fn remove_repository(dir: &Path, repository: &RepoName, dry_run: bool) -> io::Result<Removal> {
    let needle = repository.full().to_ascii_lowercase();
    let mut report = Removal::default();
    for item in fs::read_dir(dir)? {
        let item = item?;
        if !item.file_type()?.is_file()
            || item
                .file_name()
                .to_str()
                .and_then(id_of_file_name)
                .is_none()
        {
            continue;
        }
        let text = match read_bounded(&item.path()) {
            Ok(Some(bytes)) => String::from_utf8_lossy(&bytes).to_ascii_lowercase(),
            // Retiré entre-temps.
            Ok(None) => continue,
            Err(_) => {
                report.unexamined += 1;
                continue;
            }
        };
        if !cites(&text, &needle) {
            continue;
        }
        report.matched += 1;
        if !dry_run {
            match fs::remove_file(item.path()) {
                Ok(()) => report.removed += 1,
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(_) => report.failed += 1,
            }
        }
    }
    Ok(report)
}

/// `needle` (en minuscules) apparaît dans `text` (en minuscules), borné de chaque côté par
/// autre chose qu'un caractère de nom de dépôt.
fn cites(text: &str, needle: &str) -> bool {
    let is_name_byte = |b: u8| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-');
    let bytes = text.as_bytes();
    text.match_indices(needle).any(|(start, found)| {
        let before = start.checked_sub(1).and_then(|i| bytes.get(i));
        let after = bytes.get(start + found.len());
        !before.is_some_and(|&b| is_name_byte(b)) && !after.is_some_and(|&b| is_name_byte(b))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::github::PublicRepository;
    use crate::snapshot::{Limits, Store};

    fn repo(full: &str) -> RepoName {
        RepoName::parse(full).unwrap()
    }

    fn create(store: &Store, graph: &str, repositories: &[&str]) -> SnapshotId {
        let repositories: Vec<_> = repositories
            .iter()
            .zip(1..)
            .map(|(name, id)| PublicRepository {
                name: repo(name),
                id,
            })
            .collect();
        store.create(graph.as_bytes(), &repositories).unwrap().id
    }

    fn exists(dir: &Path, id: SnapshotId) -> bool {
        dir.join(format!("{}.json", id.to_hex())).exists()
    }

    #[test]
    fn remove_deletes_one_file_and_reports_a_missing_one() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path(), Limits::default()).unwrap();
        let kept = create(&store, "{}", &[]);
        let gone = create(&store, "{}", &[]);
        assert!(remove(dir.path(), gone).unwrap());
        assert!(!remove(dir.path(), gone).unwrap());
        assert!(exists(dir.path(), kept));
        assert!(!exists(dir.path(), gone));
    }

    #[test]
    fn the_running_service_notices_a_removed_file() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path(), Limits::default()).unwrap();
        let id = create(&store, "{}", &[]);
        remove(dir.path(), id).unwrap();
        assert!(store.read(id).unwrap().is_none());
        assert_eq!(store.usage().snapshots, 0);
        assert_eq!(store.usage().bytes, 0);
    }

    #[test]
    fn remove_repository_finds_every_kind_of_citation_ignoring_case() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path(), Limits::default()).unwrap();
        let analysed = create(&store, "{}", &["Example-Org/Target"]);
        let mentioned = create(
            &store,
            r#"{"nodes":[{"kind":"action","name":"checkout","namespace":"example-org/TARGET"}]}"#,
            &["other/repo"],
        );
        let image = create(
            &store,
            r#"{"nodes":[{"kind":"container-image","name":"ghcr.io/example-org/target:1"}]}"#,
            &[],
        );
        let unrelated = create(&store, r#"{"nodes":[]}"#, &["example-org/other"]);

        let dry = remove_repository(dir.path(), &repo("example-org/target"), true).unwrap();
        assert_eq!(
            dry,
            Removal {
                matched: 3,
                removed: 0,
                failed: 0,
                unexamined: 0
            }
        );
        for id in [analysed, mentioned, image, unrelated] {
            assert!(exists(dir.path(), id));
        }

        let real = remove_repository(dir.path(), &repo("example-org/target"), false).unwrap();
        assert_eq!(
            real,
            Removal {
                matched: 3,
                removed: 3,
                failed: 0,
                unexamined: 0
            }
        );
        for id in [analysed, mentioned, image] {
            assert!(!exists(dir.path(), id));
        }
        assert!(exists(dir.path(), unrelated));
    }

    #[test]
    fn remove_repository_ignores_other_files_and_counts_unreadable_ones() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path(), Limits::default()).unwrap();
        fs::write(dir.path().join("notes.json"), "example-org/target").unwrap();
        fs::write(
            dir.path().join(format!("{}.tmp", "0".repeat(32))),
            "example-org/target",
        )
        .unwrap();
        // Un format inconnu est tout de même examiné : le texte cite le dépôt.
        let future = SnapshotId::random().unwrap();
        fs::write(
            dir.path().join(format!("{}.json", future.to_hex())),
            r#"{"formatVersion":9,"cites":"Example-Org/Target"}"#,
        )
        .unwrap();
        // Trop gros : non examiné, signalé.
        let huge = SnapshotId::random().unwrap();
        let huge_path = dir.path().join(format!("{}.json", huge.to_hex()));
        fs::write(&huge_path, vec![b'x'; 3 * 1024 * 1024]).unwrap();
        drop(store);

        let report = remove_repository(dir.path(), &repo("example-org/target"), false).unwrap();
        assert_eq!(
            report,
            Removal {
                matched: 1,
                removed: 1,
                failed: 0,
                unexamined: 1
            }
        );
        assert!(dir.path().join("notes.json").exists());
        assert!(huge_path.exists());
    }

    #[test]
    fn a_match_must_be_bounded_by_characters_that_cannot_belong_to_a_name() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path(), Limits::default()).unwrap();
        let text = |value: &str| format!(r#"{{"name":"{value}"}}"#);
        let longer = create(&store, &text("example-org/target-tools"), &[]);
        let prefixed = create(&store, &text("xexample-org/target"), &[]);
        let suffixed = create(&store, &text("example-org/target_x"), &[]);
        let dotted = create(&store, &text("example-org/target.git"), &[]);
        let image = create(&store, &text("ghcr.io/example-org/target:1"), &[]);
        let url = create(
            &store,
            &text("https://github.com/Example-Org/Target/blob/main/a.yml"),
            &[],
        );
        let alone = create(&store, &text("example-org/target"), &[]);
        let second_chance = create(
            &store,
            &text("example-org/target-tools and example-org/target"),
            &[],
        );

        let report = remove_repository(dir.path(), &repo("example-org/target"), false).unwrap();
        assert_eq!((report.matched, report.removed), (4, 4));
        for id in [image, url, alone, second_chance] {
            assert!(!exists(dir.path(), id));
        }
        // Limite assumée : `target.git` et `target.` en fin de phrase ne sont pas retirés.
        for id in [longer, prefixed, suffixed, dotted] {
            assert!(exists(dir.path(), id));
        }
    }

    #[test]
    fn a_failed_deletion_does_not_stop_the_others() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path(), Limits::default()).unwrap();
        for _ in 0..3 {
            create(&store, r#"{"n":"example-org/target"}"#, &[]);
        }
        fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o500)).unwrap();
        // Le superutilisateur supprime malgré tout : le test ne vaut que pour un utilisateur ordinaire.
        let can_write = fs::File::create(dir.path().join("probe")).is_ok();
        let report = remove_repository(dir.path(), &repo("example-org/target"), false).unwrap();
        fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o700)).unwrap();
        if can_write {
            assert_eq!(report.removed, 3);
        } else {
            assert_eq!(
                report,
                Removal {
                    matched: 3,
                    removed: 0,
                    failed: 3,
                    unexamined: 0
                }
            );
            assert!(!report.is_complete());
        }
    }
}
