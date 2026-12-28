//! Portable grammar selections resolved against an application-provided catalog.
//!
//! Use [`CatalogBuilder`] to register plugin exports, variants, and profile orders.
//! Its [`build`](CatalogBuilder::build) method checks references across registrations
//! and produces a read-only [`Catalog`]. Reuse the catalog with
//! [`Grammar::compile`] for each selection.
//!
//! ```compile_fail
//! use markdown_grammar::CatalogBuilder;
//! let mut catalog = CatalogBuilder::new().build().unwrap();
//! catalog.exports().plugins.clear();
//! ```
#![forbid(unsafe_code)]

mod catalog;
mod ids;
mod metadata;
mod order;
mod recipe;
mod selection;

pub use catalog::{
    Catalog, CatalogBuilder, CatalogDescription, CatalogExports, GroupSpec, PluginRegistration,
    PluginSpec, RuleSpec,
};
pub use ids::{CatalogGroupIndex, CatalogPluginIndex, CatalogRuleIndex};
pub use metadata::{GrammarCatalog, PluginExport};
pub use order::{PhaseOrder, RuleOrder};
pub use recipe::{GrammarConfiguration, GrammarConfigurationError, PluginSelection};
pub use selection::{Grammar, Plugin};
