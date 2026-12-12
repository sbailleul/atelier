//! Corps de réponse en deux morceaux, pour servir le document gardé sans le recopier
//! ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md), « Recopie du document »).
//!
//! Le document gardé n'a pas d'`analysisId` : la réponse le porte en tête, ce qui faisait
//! recopier jusqu'à 2 Mio par réponse. Ici, seul le morceau d'en-tête (une cinquantaine
//! d'octets) est alloué ; le reste est le document lui-même, compté par référence. Le choix
//! est préféré à une limite du nombre de réponses simultanées : il supprime la copie au lieu
//! de la borner.

use std::convert::Infallible;
use std::pin::Pin;
use std::task::{Context, Poll};

use axum::body::{Body, Bytes};
use http_body::{Frame, SizeHint};

use super::reserve::AnalysisId;

/// Deux morceaux envoyés l'un après l'autre. La taille totale est connue : `Content-Length`.
struct Chunks {
    head: Option<Bytes>,
    tail: Option<Bytes>,
}

impl http_body::Body for Chunks {
    type Data = Bytes;
    type Error = Infallible;

    fn poll_frame(
        mut self: Pin<&mut Self>,
        _cx: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Bytes>, Infallible>>> {
        let this = &mut *self;
        let next = this.head.take().or_else(|| this.tail.take());
        Poll::Ready(next.map(|chunk| Ok(Frame::data(chunk))))
    }

    fn is_end_stream(&self) -> bool {
        self.head.is_none() && self.tail.is_none()
    }

    fn size_hint(&self) -> SizeHint {
        let len = |chunk: &Option<Bytes>| chunk.as_ref().map_or(0, Bytes::len);
        SizeHint::with_exact((len(&self.head) + len(&self.tail)) as u64)
    }
}

/// Le document en tête duquel le champ `analysisId` est ajouté, sans relire ni resérialiser
/// le graphe.
pub(super) fn with_analysis_id(document: &Bytes, id: AnalysisId) -> Body {
    // Un `Graph` sérialisé est un objet non vide : une virgule suit toujours le champ ajouté.
    if document.first() != Some(&b'{') {
        return Body::from(document.clone());
    }
    let head = format!(r#"{{"analysisId":"{}","#, id.to_hex());
    Body::new(Chunks {
        head: Some(Bytes::from(head)),
        tail: Some(document.slice(1..)),
    })
}

#[cfg(test)]
mod tests {
    use http_body::Body as _;
    use http_body_util::BodyExt as _;

    use super::*;

    #[tokio::test]
    async fn the_document_is_served_after_the_id_without_being_copied() {
        let document = Bytes::from_static(br#"{"nodes":[],"edges":[]}"#);
        let id = AnalysisId::from_hex(&"ab".repeat(16));
        let mut body = with_analysis_id(&document, id);

        let expected = format!(
            r#"{{"analysisId":"{}","nodes":[],"edges":[]}}"#,
            "ab".repeat(16)
        );
        assert_eq!(body.size_hint().exact(), Some(expected.len() as u64));

        let head = body.frame().await.unwrap().unwrap().into_data().unwrap();
        let tail = body.frame().await.unwrap().unwrap().into_data().unwrap();
        assert!(body.frame().await.is_none());
        assert_eq!([head.as_ref(), tail.as_ref()].concat(), expected.as_bytes());
        // Le second morceau est le document lui-même, pas une copie.
        assert_eq!(tail.as_ptr(), document[1..].as_ptr());
    }

    #[tokio::test]
    async fn a_document_that_is_not_an_object_is_served_as_is() {
        let document = Bytes::from_static(b"[]");
        let mut body = with_analysis_id(&document, AnalysisId::from_hex(&"00".repeat(16)));
        let chunk = body.frame().await.unwrap().unwrap().into_data().unwrap();
        assert_eq!(chunk, document);
    }
}
