use markdown_runtime_abi_wasm::contracts::parser_contract;
use markdown_runtime_wire::projection::DocumentOutput;

fn main() -> markdown_contract_export::Result<()> {
    let directory = std::env::args_os()
        .nth(1)
        .ok_or("Pass the output directory")?;
    let directory = std::path::Path::new(&directory);
    markdown_contract_export::write(directory, &parser_contract()?)?;

    let modes = serde_json::json!({
        "omit": DocumentOutput::Omit,
        "plain": DocumentOutput::Plain,
        "withSyntax": DocumentOutput::WithSyntax,
    });
    std::fs::write(
        directory.join("document-modes.json"),
        serde_json::to_vec(&modes)?,
    )?;
    Ok(())
}
