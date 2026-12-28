//! The syntax catalog describes available implementations. Native presets are compiled on demand.
pub use markdown_grammar::*;
pub use traq_markdown_features::syntax_catalog;

use crate::presets;
use traq_markdown_features::GrammarProfile;

pub fn grammar(version: &str) -> Result<crate::CompiledRules, UnknownPreset> {
    let profile = GrammarProfile::ALL
        .into_iter()
        .find(|profile| profile.preset_name() == version)
        .ok_or_else(|| UnknownPreset(version.to_owned()))?;

    let grammar = match profile {
        GrammarProfile::Commonmark => presets::commonmark::grammar(),
        GrammarProfile::TraqV1 => presets::traq::v1::grammar(),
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
