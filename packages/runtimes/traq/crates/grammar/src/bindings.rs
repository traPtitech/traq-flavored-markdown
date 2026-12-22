//! The syntax catalog describes available implementations. Native presets are compiled on demand.
pub use markdown_runtime_grammar::*;
pub use traq_markdown_features::syntax_catalog;

use crate::presets;

pub fn grammar(version: &str) -> Result<crate::Grammar, UnknownPreset> {
    let grammar = match version {
        "commonmark" => presets::commonmark::grammar(),
        "traq.v1" => presets::traq::v1::grammar(),
        _ => return Err(UnknownPreset(version.to_owned())),
    };

    Ok(grammar.clone())
}

pub fn parser(version: &str) -> Result<crate::Parser, UnknownPreset> {
    grammar(version).map(|grammar| crate::Parser::new(&grammar))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnknownPreset(pub String);

impl std::fmt::Display for UnknownPreset {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "unknown grammar version: {}", self.0)
    }
}

impl std::error::Error for UnknownPreset {}
