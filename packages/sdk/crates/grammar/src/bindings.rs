//! Named native grammars and SDK metadata owned by this distribution.
mod catalog;
mod composition;
mod exports;
mod ids;
pub use catalog::{Catalog, CatalogDescription, PresetSpec, RuleSpec};
pub use composition::{Composition, CompositionError, GroupSpec, PluginSpec};
pub use exports::{CatalogExports, ExportEntry, ExportTree};
pub use ids::{GroupId, PluginId, PresetId, RuleId};

mod presets;
pub(crate) use presets::PRESETS;
pub use presets::preset_exports;

use std::sync::LazyLock;

pub fn bundled() -> &'static Catalog {
    static CATALOG: LazyLock<Catalog> = LazyLock::new(crate::presets::exports::catalog);
    &CATALOG
}

/// Stable grammar identifiers and their compiled implementations.
/// Package releases may add identifiers, but must preserve existing grammars.
pub fn grammars() -> &'static std::collections::BTreeMap<String, crate::Grammar> {
    static GRAMMARS: LazyLock<std::collections::BTreeMap<String, crate::Grammar>> =
        LazyLock::new(|| {
            PRESETS
                .iter()
                .map(|preset| (preset.name(), (preset.grammar)().clone()))
                .collect()
        });

    &GRAMMARS
}

/// Resolve the exact stored identifier; unknown versions never use a fallback.
pub fn grammar(version: &str) -> Result<crate::Grammar, UnknownPreset> {
    grammars()
        .get(version)
        .cloned()
        .ok_or_else(|| UnknownPreset(version.to_owned()))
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
