#![forbid(unsafe_code)]

#[cfg(feature = "runtime")]
#[path = "src/node_catalog.rs"]
mod node_catalog;
#[cfg(feature = "runtime")]
#[path = "src/node_export.rs"]
mod node_export;

#[cfg(feature = "runtime")]
fn main() -> markdown_contract_export::Result<()> {
    use std::{env, fs, path::PathBuf};

    println!("cargo::rerun-if-changed=src/node_catalog.rs");
    println!("cargo::rerun-if-changed=src/node_export.rs");

    let nodes = node_export::node_contracts()?.resolve()?;
    let output = PathBuf::from(env::var("OUT_DIR")?).join("payload-layout.json");
    fs::write(output, serde_json::to_vec(nodes.payload_layout())?)?;
    Ok(())
}

#[cfg(not(feature = "runtime"))]
fn main() {}
