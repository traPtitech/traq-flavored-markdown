//! Portable grammar selections resolved against an application-provided registry.
#![forbid(unsafe_code)]

mod catalog;
mod exports;
mod ids;
mod metadata;
mod recipe;

pub use catalog::{Catalog, CatalogDescription, GroupSpec, PluginSpec, PresetSpec, RuleSpec};
pub use exports::{CatalogExports, ExportEntry, ExportTree};
pub use ids::{GroupId, PluginId, PresetId, RuleId};
pub use metadata::{GrammarCatalog, PluginExport};
pub use recipe::{GrammarConfiguration, GrammarConfigurationError, PluginSelection, RuleOrder};
