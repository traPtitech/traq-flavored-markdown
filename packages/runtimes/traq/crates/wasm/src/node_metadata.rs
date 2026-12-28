use markdown_contract_export::{NodeManifest, Result};
use std::collections::HashSet;

pub(crate) fn export() -> Result<NodeManifest> {
    let manifest = traq_markdown_wire::nodes::contracts()?;

    let expected: HashSet<_> = traq_markdown_features::all()
        .iter()
        .flat_map(|feature| {
            feature
                .contract
                .payloads
                .iter()
                .map(|payload| payload.kind.as_str())
        })
        .collect();

    let actual: HashSet<_> = manifest.nodes.keys().map(String::as_str).collect();
    if actual != expected {
        return Err("SDK feature payloads and exported node contracts differ".into());
    }

    Ok(manifest)
}
