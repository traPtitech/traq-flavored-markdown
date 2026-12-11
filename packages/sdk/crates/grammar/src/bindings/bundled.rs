use super::{Catalog, PRESETS, preset_exports};

/// Export members are SDK API names. Display labels never resolve these members.
pub(super) fn catalog() -> Catalog {
    let mut catalog = Catalog::default();

    for feature in traq_markdown_features::all() {
        let index = catalog.plugin((feature.syntax)());

        assert!(
            catalog
                .exports_mut()
                .plugins
                .entry(feature.export.group.into())
                .or_default()
                .insert(feature.export.member.into(), index)
                .is_none(),
            "duplicate SDK feature export"
        );
    }

    for preset in PRESETS {
        catalog.preset(&preset.builder()).expect("valid preset");
    }

    catalog.exports_mut().presets = preset_exports();
    catalog
}
