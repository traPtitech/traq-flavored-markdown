//! The syntax catalog describes available implementations. Native presets are compiled on demand.
pub use markdown_grammar::{
    Catalog, CatalogDescription, CatalogExports, CatalogGroupIndex, CatalogPluginIndex,
    CatalogRuleIndex, GrammarCatalog, GrammarConfiguration, GroupSpec, PluginExport,
    PluginSelection, PluginSpec, RuleSpec,
};
pub use traq_markdown_features::{UnknownPreset, syntax_catalog};

use crate::presets;
use traq_markdown_features::GrammarProfile;

pub fn grammar(preset: &str) -> Result<crate::CompiledRules, UnknownPreset> {
    let grammar = match preset.parse::<GrammarProfile>()? {
        GrammarProfile::Commonmark => presets::commonmark::grammar(),
        GrammarProfile::TraqV1 => presets::traq::v1::grammar(),
    };

    Ok(grammar.clone())
}

pub fn parser(preset: &str) -> Result<crate::Parser, UnknownPreset> {
    grammar(preset).map(|grammar| crate::Parser::new(&grammar))
}
