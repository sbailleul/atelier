//! Commandes de l'exploitant (ADR 0009, « Retrait »), sans route ni authentification : elles
//! s'exécutent sur le serveur, avec le binaire.
//!
//! ```text
//! backend snapshots remove <id>
//! backend snapshots remove-repository <owner>/<repo> [--dry-run]
//! ```
//!
//! Le dossier est `SNAPSHOT_DIR`. Rien n'écrit un identifiant : ni la sortie, ni les erreurs.
//!
//! Codes de sortie : 0 réussi, 1 erreur d'entrée-sortie ou fichiers non examinés ou non
//! supprimés, 2 arguments invalides, 3 `remove` : instantané introuvable. Les comptes vont sur
//! la sortie standard, les messages d'erreur sur la sortie d'erreur.

use std::ffi::OsStr;
use std::io::Write;
use std::path::Path;

use super::admin;
use super::id::SnapshotId;
use crate::github::RepoName;

const USAGE: &str = "usage:\n  backend snapshots remove <id>\n  backend snapshots remove-repository <owner>/<repo> [--dry-run]";

/// Code de sortie : succès.
pub const EXIT_OK: u8 = 0;
/// Code de sortie : erreur d'entrée-sortie, configuration absente, ou fichiers non examinés
/// ou non supprimés par `remove-repository`.
pub const EXIT_FAILURE: u8 = 1;
/// Code de sortie : arguments invalides.
pub const EXIT_USAGE: u8 = 2;
/// Code de sortie : `remove` ne trouve pas l'instantané, distinct d'une erreur pour qu'un
/// script sache qu'il n'y a plus rien à retirer.
pub const EXIT_NOT_FOUND: u8 = 3;

#[derive(Debug, PartialEq, Eq)]
pub enum Command {
    Remove(SnapshotId),
    RemoveRepository { repository: RepoName, dry_run: bool },
}

impl Command {
    /// Lit les arguments qui suivent `snapshots`. `None` : ils ne forment pas une commande.
    #[must_use]
    pub fn parse<S: AsRef<str>>(args: &[S]) -> Option<Self> {
        let args: Vec<&str> = args.iter().map(AsRef::as_ref).collect();
        match args.as_slice() {
            ["remove", id] => SnapshotId::parse(id).map(Self::Remove),
            ["remove-repository", repository] => Some(Self::RemoveRepository {
                repository: RepoName::parse(repository)?,
                dry_run: false,
            }),
            ["remove-repository", repository, "--dry-run"]
            | ["remove-repository", "--dry-run", repository] => Some(Self::RemoveRepository {
                repository: RepoName::parse(repository)?,
                dry_run: true,
            }),
            _ => None,
        }
    }
}

/// Exécute `snapshots <args>` et rend le code de sortie du processus.
pub fn run<S: AsRef<str>>(
    args: &[S],
    dir: Option<&OsStr>,
    out: &mut impl Write,
    err: &mut impl Write,
) -> u8 {
    let Some(command) = Command::parse(args) else {
        let _ = writeln!(err, "invalid arguments\n{USAGE}");
        return EXIT_USAGE;
    };
    let Some(dir) = dir.map(Path::new) else {
        let _ = writeln!(err, "SNAPSHOT_DIR is not set");
        return EXIT_FAILURE;
    };
    match execute(&command, dir, out, err) {
        Ok(code) => code,
        Err(error) => {
            let _ = writeln!(err, "failed: {error}");
            EXIT_FAILURE
        }
    }
}

fn execute(
    command: &Command,
    dir: &Path,
    out: &mut impl Write,
    err: &mut impl Write,
) -> std::io::Result<u8> {
    match command {
        Command::Remove(id) => {
            if admin::remove(dir, *id)? {
                writeln!(out, "removed")?;
                Ok(EXIT_OK)
            } else {
                writeln!(err, "no such snapshot")?;
                Ok(EXIT_NOT_FOUND)
            }
        }
        Command::RemoveRepository {
            repository,
            dry_run,
        } => {
            let report = admin::remove_repository(dir, repository, *dry_run)?;
            if *dry_run {
                writeln!(out, "{} snapshot(s) would be removed", report.matched)?;
            } else {
                writeln!(out, "{} snapshot(s) removed", report.removed)?;
            }
            if report.failed > 0 {
                writeln!(out, "{} snapshot(s) could not be deleted", report.failed)?;
                writeln!(
                    err,
                    "some files could not be deleted: run the command again"
                )?;
            }
            if report.unexamined > 0 {
                writeln!(
                    out,
                    "{} file(s) could not be examined (too big or unreadable)",
                    report.unexamined
                )?;
                writeln!(
                    err,
                    "files not examined: no identifier is shown, look for them in SNAPSHOT_DIR \
                     (over 2.25 MiB, or not JSON) and delete by hand those that cite the repository"
                )?;
            }
            Ok(if report.is_complete() {
                EXIT_OK
            } else {
                EXIT_FAILURE
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEX: &str = "0123456789abcdef0123456789abcdef";

    fn run_in(dir: Option<&Path>, args: &[&str]) -> (u8, String, String) {
        let (mut out, mut err) = (Vec::new(), Vec::new());
        let code = run(args, dir.map(Path::as_os_str), &mut out, &mut err);
        (
            code,
            String::from_utf8(out).unwrap(),
            String::from_utf8(err).unwrap(),
        )
    }

    #[test]
    fn parses_the_two_commands() {
        assert_eq!(
            Command::parse(&["remove", HEX]),
            Some(Command::Remove(SnapshotId::parse(HEX).unwrap()))
        );
        let repository = RepoName::parse("example-org/example-repo").unwrap();
        for args in [
            ["remove-repository", "example-org/example-repo", "--dry-run"],
            ["remove-repository", "--dry-run", "example-org/example-repo"],
        ] {
            assert_eq!(
                Command::parse(&args),
                Some(Command::RemoveRepository {
                    repository: repository.clone(),
                    dry_run: true
                })
            );
        }
        assert_eq!(
            Command::parse(&["remove-repository", "example-org/example-repo"]),
            Some(Command::RemoveRepository {
                repository,
                dry_run: false
            })
        );
    }

    #[test]
    fn rejects_anything_else() {
        for args in [
            &[][..],
            &["remove"],
            &["remove", "../x"],
            &["remove", "0123456789ABCDEF0123456789ABCDEF"],
            &["remove", HEX, "extra"],
            &["remove-repository"],
            &["remove-repository", "no-slash"],
            &["remove-repository", "a/b/c"],
            &["remove-repository", "a/b", "--force"],
            &["purge"],
        ] {
            assert_eq!(Command::parse(args), None, "{args:?}");
        }
    }

    #[test]
    fn bad_arguments_exit_with_usage() {
        let (code, out, err) = run_in(Some(Path::new("/nonexistent")), &["remove", "x"]);
        assert_eq!((code, out.as_str()), (EXIT_USAGE, ""));
        assert!(err.contains("usage"), "{err}");
    }

    #[test]
    fn a_missing_directory_setting_is_reported() {
        let (code, _, err) = run_in(None, &["remove", HEX]);
        assert_eq!(code, EXIT_FAILURE);
        assert!(err.contains("SNAPSHOT_DIR"), "{err}");
    }

    #[test]
    fn remove_never_prints_the_id() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(format!("{HEX}.json"));
        std::fs::write(&file, "{}").unwrap();
        let (code, out, err) = run_in(Some(dir.path()), &["remove", HEX]);
        assert_eq!(
            (code, out.as_str(), err.as_str()),
            (EXIT_OK, "removed\n", "")
        );
        assert!(!file.exists());

        let (code, out, err) = run_in(Some(dir.path()), &["remove", HEX]);
        assert_eq!((code, out.as_str()), (EXIT_NOT_FOUND, ""));
        assert_eq!(err, "no such snapshot\n");
        assert!(!format!("{out}{err}").contains(HEX));
    }

    #[test]
    fn the_exit_codes_are_distinct_and_documented() {
        assert_eq!(
            [EXIT_OK, EXIT_FAILURE, EXIT_USAGE, EXIT_NOT_FOUND],
            [0, 1, 2, 3]
        );
    }

    #[test]
    fn an_unreadable_directory_is_an_io_failure_on_stderr() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("absent");
        let (code, out, err) = run_in(Some(&missing), &["remove-repository", "a/b"]);
        assert_eq!((code, out.as_str()), (EXIT_FAILURE, ""));
        assert!(err.starts_with("failed:"), "{err}");
    }

    #[test]
    fn unexamined_files_are_counted_on_stdout_explained_on_stderr_and_fail() {
        let dir = tempfile::tempdir().unwrap();
        let huge = dir.path().join(format!("{HEX}.json"));
        std::fs::write(&huge, vec![b' '; 3 * 1024 * 1024]).unwrap();
        let (code, out, err) = run_in(Some(dir.path()), &["remove-repository", "a/b"]);
        assert_eq!(code, EXIT_FAILURE);
        assert!(out.contains("0 snapshot(s) removed\n"), "{out}");
        assert!(out.contains("1 file(s) could not be examined"), "{out}");
        assert!(err.contains("delete by hand"), "{err}");
        assert!(!format!("{out}{err}").contains(HEX));
    }

    #[test]
    fn remove_repository_reports_counts_only() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(format!("{HEX}.json"));
        std::fs::write(&file, r#"{"namespace":"Example-Org/Example-Repo"}"#).unwrap();
        let args = ["remove-repository", "example-org/example-repo"];

        let (code, out, _) = run_in(Some(dir.path()), &[args[0], args[1], "--dry-run"]);
        assert_eq!(
            (code, out.as_str()),
            (EXIT_OK, "1 snapshot(s) would be removed\n")
        );
        assert!(file.exists());

        let (code, out, _) = run_in(Some(dir.path()), &args);
        assert_eq!((code, out.as_str()), (EXIT_OK, "1 snapshot(s) removed\n"));
        assert!(!file.exists());
    }
}
