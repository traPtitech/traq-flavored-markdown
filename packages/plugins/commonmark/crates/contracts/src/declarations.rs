use markdown_definitions::PluginDeclaration;
use std::sync::LazyLock;

/// Shared plugin declarations. Node types supply their own generated metadata.
pub struct PluginDeclarations {
    pub core: PluginDeclaration,
    pub html: PluginDeclaration,
}

pub fn declarations() -> &'static PluginDeclarations {
    static PRESET: LazyLock<PluginDeclarations> = LazyLock::new(|| {
        let commonmark = PluginDeclaration::group("commonmark");

        PluginDeclarations {
            core: commonmark.plugin("core"),
            html: commonmark.plugin("html"),
        }
    });

    &PRESET
}
