//! Run with `cargo run -p markdown-contract-export --example projection`.
use markdown_contract_export::{
    AbiContract, ContractSchema, ExportContract, Input, Output, ParseModes, ParserContract, Result,
    WasmExport, WasmType,
};
use schemars::{JsonSchema, generate::Contract};

#[derive(JsonSchema)]
pub enum AnalysisError {
    InvalidOptions,
}

#[derive(JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct GrammarCatalog {
    pub profiles: Vec<String>,
}

#[derive(JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LineOptions {
    pub include_blank_lines: bool,
}

#[derive(JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Projection {
    pub options: LineOptions,
}

fn main() -> Result<()> {
    let project = WasmExport::new("project", &[WasmType::I32], &[WasmType::I32])
        .operation(Input::Json, Output::Processing)
        .request_schema("Projection")
        .projection("plainText", None, "Text");

    let abi = AbiContract::buffered(
        ParseModes {
            document: 0,
            inline: 1,
        },
        ContractSchema::of::<AnalysisError>(Contract::Serialize, "$.abi.error", Some("Error"))?,
        [],
        [("project", project)],
    )?;

    let catalog =
        ContractSchema::of::<GrammarCatalog>(Contract::Serialize, "$.grammarCatalog", None)?;
    let mut parser = ParserContract::new(abi, catalog);
    parser.request::<Projection>("Projection")?;
    parser.request::<LineOptions>("LineOptions")?;
    parser.response::<String>("Text")?;
    parser.validate()?;

    println!("{}", serde_json::to_string_pretty(&parser)?);
    Ok(())
}
