use crate::{Grammar, GrammarBuilder, presets};

/// One list owns both SDK names and native implementations. Builders are used
/// only by the editable Catalog API; normal configuration uses the cached grammar.
pub(super) struct Preset {
    group: &'static [&'static str],
    leaf: &'static str,
    grammar: fn() -> &'static Grammar,
    builder: fn() -> GrammarBuilder,
}

pub(super) const PRESETS: &[Preset] = &[
    Preset {
        group: &[],
        leaf: "commonmark",
        grammar: presets::commonmark::grammar,
        builder: presets::commonmark::builder,
    },
    Preset {
        group: &["traq"],
        leaf: "v1",
        grammar: presets::traq::v1::grammar,
        builder: presets::traq::v1::builder,
    },
];

impl Preset {
    pub(super) fn grammar(&self) -> &'static Grammar {
        (self.grammar)()
    }

    pub(super) fn builder(&self) -> GrammarBuilder {
        (self.builder)()
    }

    pub(super) fn name(&self) -> String {
        let mut name = String::new();

        for part in self.group {
            name.push_str(part);
            name.push('.');
        }

        name.push_str(self.leaf);
        name
    }
}

/// SDK export paths without constructing a Catalog or compiling any grammar.
/// Numeric leaves retain the existing metadata format, not runtime lookup IDs.
pub fn preset_exports() -> super::ExportTree<super::PresetId> {
    let mut exports = super::ExportTree::new();

    for (index, preset) in PRESETS.iter().enumerate() {
        let mut group = &mut exports;

        for part in preset.group {
            let entry = group
                .entry((*part).into())
                .or_insert_with(|| super::ExportEntry::Group(super::ExportTree::new()));

            let super::ExportEntry::Group(nested) = entry else {
                panic!("conflicting preset export path")
            };

            group = nested;
        }

        assert!(
            group
                .insert(
                    preset.leaf.into(),
                    super::ExportEntry::Id(super::PresetId(index))
                )
                .is_none(),
            "duplicate preset export"
        );
    }

    exports
}
