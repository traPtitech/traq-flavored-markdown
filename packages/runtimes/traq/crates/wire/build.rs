#![forbid(unsafe_code)]

#[cfg(feature = "runtime")]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    use std::{env, fs, path::PathBuf};

    println!("cargo::rerun-if-changed=build.rs");

    let nodes = traq_markdown_nodes::contracts()?.resolve()?;
    let output = PathBuf::from(env::var("OUT_DIR")?).join("payload-layout.json");
    fs::write(output, serde_json::to_vec(nodes.payload_layout())?)?;
    Ok(())
}

#[cfg(not(feature = "runtime"))]
fn main() {}
