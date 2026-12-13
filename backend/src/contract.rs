//! Contrat d'API produit à partir du code
//! ([ADR 0010](../../docs/adr/0010-contrat-genere-depuis-le-code.md)).

use utoipa::OpenApi;
use utoipa::openapi::header::Header;
use utoipa::openapi::path::{Operation, PathItem};
use utoipa::openapi::schema::{Object, Type};
use utoipa::openapi::{self, RefOr};

use crate::github::GithubClient;

// `version` est celle du contrat, pas du crate : à incrémenter (mineure) quand les chemins
// ou les schémas changent.
#[derive(OpenApi)]
#[openapi(info(
    title = "atelier",
    version = "0.11.0",
    description = "API appelée par le serveur du front, pas par le navigateur (ADR 0001, 0005).\n\
        La fonction serveur du front transmet au navigateur le statut, `Problem.code`\n\
        et `Retry-After` (en secondes) des réponses `429`, `503 provider_quota_exhausted`\n\
        et `503 busy`, ou l'absence de réponse du back (ADR 0005). Il en va de même\n\
        pour les routes d'instantanés, `503 snapshot_storage_full` et\n\
        `503 snapshot_unavailable` compris (ADR 0009).\n\
        L'adresse de contact pour un retrait est une configuration du front, absente\n\
        de cette API."
))]
struct Info;

const RETRY_AFTER: &str = "\
    Secondes à attendre avant de réessayer, toujours présent là où il est déclaré.\n\
    `rate_limited` : délai avant le prochain jeton du client.\n\
    `provider_quota_exhausted` : délai avant l'échéance du quota GitHub, 60 au moins.\n\
    `busy` : 10.\n\
    `snapshot_unavailable` : échéance du quota GitHub (60 au moins), prochain jeton du budget\n\
    de vérification, ou de 10 à 60.";

/// Le document avant l'ajout des routes.
pub(crate) fn base() -> openapi::OpenApi {
    Info::openapi()
}

/// Contrat de l'API servie, tel que versionné dans `docs/api/openapi.yaml`.
#[must_use]
pub fn openapi() -> openapi::OpenApi {
    // Le fournisseur ne change que le type de l'état, pas les routes.
    let (_, mut document) = crate::router::<GithubClient>().split_for_parts();
    document
        .paths
        .paths
        .values_mut()
        .flat_map(operations)
        .for_each(describe_retry_after);
    document
}

fn operations(item: &mut PathItem) -> impl Iterator<Item = &mut Operation> {
    [
        &mut item.get,
        &mut item.put,
        &mut item.post,
        &mut item.delete,
        &mut item.options,
        &mut item.head,
        &mut item.patch,
        &mut item.trace,
    ]
    .into_iter()
    .filter_map(Option::as_mut)
}

/// `utoipa` ne permet de déclarer ni le type ni le minimum d'un en-tête de réponse.
fn describe_retry_after(operation: &mut Operation) {
    for response in operation.responses.responses.values_mut() {
        let RefOr::T(response) = response else {
            continue;
        };
        if let Some(header) = response.headers.get_mut("Retry-After") {
            let seconds = Object::builder()
                .schema_type(Type::Integer)
                .minimum(Some(1))
                .build();
            let mut described = Header::new(seconds);
            described.description = Some(RETRY_AFTER.to_owned());
            *header = RefOr::T(described);
        }
    }
}
