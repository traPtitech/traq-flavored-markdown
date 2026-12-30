//! Message meaning is collected independently of rendering and source editing.
use crate::{References, Result, presets::traq};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MessageExtractorOptions {
    /// Origin used to recognize traQ file/message URLs; empty leaves URLs as text.
    #[serde(default)]
    pub origin: String,
}

impl MessageExtractorOptions {
    pub fn canonicalize(&mut self) -> Result<()> {
        crate::links::canonicalize_origin(&mut self.origin)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MessageExtraction {
    pub message_markdown: String,
    pub attachments: Vec<String>,
    pub citations: Vec<String>,
    pub references: References,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct MessageExtractor {
    message: traq::message::Extractor,
    references: markdown_extractor::Extractor<References>,
}

impl MessageExtractor {
    pub fn new(options: MessageExtractorOptions) -> Result<Self> {
        Ok(Self {
            message: traq::message::Extractor::new(&options.origin)?,
            references: markdown_extractor::Extractor::new(&traq::references::preset()?),
        })
    }

    pub fn extract(&self, document: &markdown_ast::Document) -> Result<MessageExtraction> {
        let mut collectors = (
            self.references.collector::<crate::Error>(),
            traq::message::Collector::new(&self.message),
        );

        markdown_extractor::collect(document, &mut collectors)?;
        let (references, message) = collectors;
        let message = message.finish(document.source())?;

        Ok(MessageExtraction {
            references: references.finish(),
            message_markdown: message.source_text,
            attachments: message.attachments,
            citations: message.citations,
        })
    }
}
