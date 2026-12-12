//! Wire grammar definitions and composition against an application-provided registry.
#![forbid(unsafe_code)]

mod catalog;
mod composition;
mod edits;
mod exports;
mod ids;
mod recipe;

pub use catalog::{Catalog, CatalogDescription, PresetSpec, RuleSpec};
pub use composition::{Composition, CompositionError, GroupSpec, PluginSpec};
pub use edits::{
    GrammarBase, GrammarCatalog, GrammarConfiguration, GrammarConfigurationError, GrammarEdit,
};
pub use exports::{CatalogExports, ExportEntry, ExportTree};
pub use ids::{GroupId, PluginId, PresetId, RuleId};
pub use recipe::{GrammarRecipe, RulePrecedence};

use markdown_parser::{Grammar, GrammarBuilder, grammar, rules};
