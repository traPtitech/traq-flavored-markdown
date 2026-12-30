use markdown_contract_export::{ExportContract, NodeExporter, NodeManifest, Result, write};
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Serialize)]
struct PluginManifest {
    #[serde(flatten)]
    nodes: NodeManifest,
    syntax: Syntax,
}

impl ExportContract for PluginManifest {
    fn validate(&self) -> Result<()> {
        self.nodes.validate()
    }
}

#[derive(Serialize)]
struct Syntax {
    group: &'static str,
    members: Vec<&'static str>,
    delimiters: BTreeMap<&'static str, Vec<Delimiter>>,
}

#[derive(Serialize)]
struct Delimiter {
    variant: &'static str,
    marker: &'static str,
}

fn main() -> Result<()> {
    let mut args = std::env::args().skip(1);
    let group = args.next().ok_or("Pass the plugin group")?;
    let directory = args.next().ok_or("Pass the output directory")?;
    let mut exporter = NodeExporter::default();

    macro_rules! register {
        ($group:literal; $($payload:ty => $kind:literal),* $(,)?) => {
            $(exporter.register::<$payload>($group, $kind)?;)*
        };
    }

    macro_rules! contracts {
        ($package:ident) => {{
            $package::node_catalog!(register);

            Syntax {
                group: $package::Feature::GROUP,
                members: $package::declarations()
                    .syntax_exports()
                    .map(|declaration| declaration.name())
                    .collect(),
                delimiters: BTreeMap::new(),
            }
        }};
    }

    let syntax = match group.as_str() {
        markdown_commonmark_contracts::Feature::GROUP => contracts!(markdown_commonmark_contracts),
        markdown_extensions_contracts::Feature::GROUP => contracts!(markdown_extensions_contracts),
        markdown_traq_contracts::Feature::GROUP => {
            use markdown_traq_contracts::{Feature, SpoilerDelimiter};

            let mut syntax = contracts!(markdown_traq_contracts);
            let choices = SpoilerDelimiter::ALL.map(|delimiter| Delimiter {
                variant: delimiter.variant(),
                marker: delimiter.marker(),
            });

            syntax
                .delimiters
                .insert(Feature::Spoiler.member(), choices.into());
            syntax
        }
        _ => return Err(format!("Unknown plugin group: {group}").into()),
    };

    write(
        directory,
        &PluginManifest {
            nodes: exporter.finish()?,
            syntax,
        },
    )
}
