//! PlainText rendering policy for traQ messages.

use crate::presets::traq::labels::{DEFAULT, Labels};
use crate::presets::traq::plain_text;
use markdown_renderer::Renderer;
use markdown_traq_contracts::EmbeddingKind;
use serde::{Deserialize, Serialize};

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "snake_case")]
pub enum WhitespacePolicy {
    Preserve,
    #[default]
    Collapse,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "snake_case")]
pub enum SpoilerPolicy {
    #[default]
    Mask,
    Reveal,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlainTextRendererOptions {
    #[serde(default)]
    pub origin: String,
    #[serde(default)]
    pub whitespace: WhitespacePolicy,
    /// Inherits `whitespace` when omitted.
    #[serde(default)]
    pub line_breaks: Option<WhitespacePolicy>,
    #[serde(default)]
    pub spoilers: SpoilerPolicy,
    #[serde(default)]
    pub attachment_label: Option<String>,
    #[serde(default)]
    pub citation_label: Option<String>,
}

impl PlainTextRendererOptions {
    /// Collapse explicit defaults into the same cache key as omitted options.
    pub fn canonicalize(&mut self) -> crate::Result<()> {
        crate::links::canonicalize_origin(&mut self.origin)?;

        if self.line_breaks == Some(self.whitespace) {
            self.line_breaks = None;
        }

        if self.attachment_label.as_deref() == Some(DEFAULT.for_kind(EmbeddingKind::File)) {
            self.attachment_label = None;
        }

        if self.citation_label.as_deref() == Some(DEFAULT.for_kind(EmbeddingKind::Message)) {
            self.citation_label = None;
        }

        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct PlainTextRenderer {
    renderer: Renderer,
    whitespace: WhitespacePolicy,
    line_breaks: WhitespacePolicy,
}

impl PlainTextRenderer {
    pub fn new(options: PlainTextRendererOptions) -> crate::Result<Self> {
        let labels = Labels {
            attachment: options.attachment_label,
            citation: options.citation_label,
        };

        let preset =
            plain_text::configured_builder(&options.origin, labels, options.spoilers)?.build()?;

        Ok(Self {
            renderer: Renderer::new(&preset),
            whitespace: options.whitespace,
            line_breaks: options.line_breaks.unwrap_or(options.whitespace),
        })
    }

    /// Share one validation with other native consumers during this borrow.
    pub fn render(&self, document: &markdown_ast::Document) -> crate::Result<String> {
        let text = self.renderer.render(document)?;

        Ok(normalize_whitespace(
            text,
            self.whitespace,
            self.line_breaks,
        ))
    }
}

fn normalize_whitespace(
    text: String,
    whitespace: WhitespacePolicy,
    line_breaks: WhitespacePolicy,
) -> String {
    use WhitespacePolicy::{Collapse, Preserve};

    if (whitespace, line_breaks) == (Preserve, Preserve) {
        return text;
    }

    let mut result = String::with_capacity(text.len());
    let mut pending_space = false;
    let mut line_start = true;

    for ch in text.chars() {
        let is_break = matches!(
            ch,
            '\n' | '\r' | '\u{b}' | '\u{c}' | '\u{85}' | '\u{2028}' | '\u{2029}'
        );
        let policy = if is_break { line_breaks } else { whitespace };

        if ch.is_whitespace() && policy == Collapse {
            pending_space = !line_start;
            continue;
        }

        if pending_space && !is_break {
            result.push(' ');
        }

        result.push(ch);
        pending_space = false;
        line_start = is_break;
    }

    result
}
