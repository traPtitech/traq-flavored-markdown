//! Message meaning is collected independently of rendering and source editing.
use crate::{References, Result, presets::traq};
use markdown_extractor::Collector;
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
        let (references, message) = markdown_extractor::collect(document, self.collectors())?;
        Ok(MessageExtraction::new(references, message))
    }

    pub(crate) fn collectors<'a>(
        &self,
    ) -> impl Collector<
        'a,
        Scope = ((), ()),
        Output = (References, traq::message::Message),
        Error = crate::Error,
    > {
        (
            self.references.collector::<crate::Error>(),
            traq::message::Collector::new(&self.message),
        )
    }
}

impl MessageExtraction {
    pub(crate) fn new(references: References, message: traq::message::Message) -> Self {
        Self {
            references,
            message_markdown: message.source_text,
            attachments: message.attachments,
            citations: message.citations,
        }
    }
}
