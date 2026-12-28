use markdown_runtime_abi_wasm::contracts::{parser_contract, projection};
use markdown_runtime_wire::projection::DocumentOutput;

fn main() -> markdown_contract_export::Result<()> {
    let directory = std::env::args_os()
        .nth(1)
        .ok_or("Pass the output directory")?;
    let directory = std::path::Path::new(&directory);
    markdown_contract_export::write(directory, &parser_contract()?)?;

    let roles: std::collections::BTreeMap<_, _> = projection::ROLES
        .into_iter()
        .map(|role| (role.name(), role))
        .collect();
    let contract = serde_json::json!({
        "modes": {
            "omit": DocumentOutput::Omit,
            "plain": DocumentOutput::Plain,
            "withSyntax": DocumentOutput::WithSyntax,
        },
        "roles": roles,
    });

    std::fs::write(
        directory.join("projection.json"),
        serde_json::to_vec(&contract)?,
    )?;

    Ok(())
}
