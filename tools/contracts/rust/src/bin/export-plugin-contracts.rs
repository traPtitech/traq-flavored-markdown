use markdown_contract_export::{NodeExporter, Result, write};
use std::{fs, path::Path};

fn main() -> Result<()> {
    let mut args = std::env::args().skip(1);
    let group = args.next().ok_or("Pass the plugin group")?;
    let directory = args.next().ok_or("Pass the output directory")?;
    let directory = Path::new(&directory);
    let mut exporter = NodeExporter::default();

    macro_rules! register {
        ($group:literal; $($payload:ty => $kind:literal),+ $(,)?) => {
            $(exporter.register::<$payload>($group, $kind)?;)+
        };
    }

    let syntax = match group.as_str() {
        "commonmark" => {
            markdown_commonmark_contracts::node_catalog!(register);

            let members = markdown_commonmark_contracts::declarations()
                .syntax_exports()
                .map(|declaration| declaration.name())
                .collect::<Vec<_>>();

            Some(members)
        }
        "extensions" => {
            markdown_extensions_contracts::node_catalog!(register);
            None
        }
        "traq" => {
            markdown_traq_contracts::node_catalog!(register);
            None
        }
        _ => return Err(format!("Unknown plugin group: {group}").into()),
    };

    write(directory, &exporter.finish()?)?;

    if let Some(members) = syntax {
        fs::write(
            directory.join("syntax.json"),
            serde_json::to_vec_pretty(&members)?,
        )?;
    }

    Ok(())
}
