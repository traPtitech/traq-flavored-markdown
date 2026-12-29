//! Display labels shared by source-preserving extraction and plain-text rendering.
use crate::links::Target;
use markdown_traq_contracts::EmbeddingKind;

pub(crate) struct Labels {
    pub attachment: Option<String>,
    pub citation: Option<String>,
}

pub(crate) const DEFAULT: Labels = Labels {
    attachment: None,
    citation: None,
};

impl Labels {
    pub fn for_embedding(&self, kind: EmbeddingKind) -> &str {
        match kind {
            EmbeddingKind::File => self.attachment.as_deref().unwrap_or("[添付ファイル]"),
            EmbeddingKind::Message => self.citation.as_deref().unwrap_or("[引用メッセージ]"),
        }
    }

    pub fn for_target(&self, target: &Target) -> &str {
        self.for_embedding(match target {
            Target::File { .. } => EmbeddingKind::File,
            Target::Message { .. } => EmbeddingKind::Message,
        })
    }
}
