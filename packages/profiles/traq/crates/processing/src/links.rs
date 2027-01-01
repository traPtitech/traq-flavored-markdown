//! traQ resource link policy shared by the message and plain-text projections.
//! Exact lexical matching shared with TypeScript through traq-links.json.
use markdown_commonmark_contracts::{Link, LinkDestinationKind, LinkForm};
use markdown_traq_contracts::{Embedding, EmbeddingKind, ReferenceId};

pub const MAX_ORIGIN_BYTES: usize = 2048;

fn canonical_origin(origin: &str) -> crate::Result<&str> {
    if origin.len() > MAX_ORIGIN_BYTES {
        Err(crate::Error::ResourceLimit {
            resource: "origin_bytes",
            limit: MAX_ORIGIN_BYTES,
            actual: Some(origin.len()),
        })
    } else {
        Ok(origin.trim_end_matches('/'))
    }
}

pub(crate) fn canonicalize_origin(origin: &mut String) -> crate::Result<()> {
    origin.truncate(canonical_origin(origin)?.len());
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Target {
    pub kind: EmbeddingKind,
    pub id: ReferenceId,
}

impl Target {
    pub fn from_embedding(embedding: &Embedding) -> Option<Self> {
        Some(Self {
            kind: embedding.kind,
            id: embedding.id.canonical()?,
        })
    }
}

/// Classifies absolute traQ resource URLs using an exact configured prefix.
/// This is a lexical classifier, not a URL resolver: relative URLs are never
/// joined to a base URL. An empty origin explicitly disables classification.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct TraqUrlClassifier {
    origin: Option<String>,
}

impl TraqUrlClassifier {
    pub fn new(origin: &str) -> crate::Result<Self> {
        let origin = canonical_origin(origin)?;

        Ok(Self {
            origin: (!origin.is_empty()).then(|| origin.into()),
        })
    }

    pub(crate) fn classify_link(&self, link: &Link) -> Option<Target> {
        if (link.form, link.destination.kind)
            == (LinkForm::Linkify, LinkDestinationKind::BareDomain)
        {
            return None;
        }

        self.classify(&link.destination.url)
    }

    fn classify(&self, url: &str) -> Option<Target> {
        let origin = self.origin.as_deref()?;
        let path = url.strip_prefix(origin)?.split(['?', '#']).next()?;

        let (route, id) = path.strip_prefix('/')?.split_once('/')?;
        let kind = match route {
            "files" => EmbeddingKind::File,
            "messages" => EmbeddingKind::Message,
            _ => return None,
        };

        Some(Target {
            kind,
            id: ReferenceId::parse_hyphenated(id)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_url_contract() {
        #[derive(serde::Deserialize)]
        struct Fixture {
            name: String,
            origin: String,
            url: String,
            target: serde_json::Value,
        }

        let fixtures: Vec<Fixture> = serde_json::from_str(include_str!(
            "../../../../../../tests/fixtures/traq/traq-links.json"
        ))
        .unwrap();

        for fixture in fixtures {
            let target = TraqUrlClassifier::new(&fixture.origin)
                .unwrap()
                .classify(&fixture.url)
                .map(|target| serde_json::json!({"type": target.kind, "id": target.id.to_string()}))
                .unwrap_or(serde_json::Value::Null);

            assert_eq!(target, fixture.target, "{}", fixture.name);
        }
    }
}
