pub mod projection;

pub use markdown_contract_export::ParserContract;
use markdown_contract_export::{AbiContract, ContractSchema, Input, Output, ParseModes};
use markdown_grammar::{GrammarCatalog, GrammarConfiguration};
use markdown_runtime_wire::{Error, ParseMode, source_syntax::SyntaxRecords};
use schemars::generate::Contract;

mod exports {
    use markdown_contract_export::wasm_export_descriptors;

    crate::parser_wasm_exports!(wasm_export_descriptors);
}

pub fn parser_contract() -> markdown_contract_export::Result<ParserContract> {
    let abi = AbiContract::buffered(
        ParseModes {
            document: ParseMode::Document as u32,
            inline: ParseMode::Inline as u32,
        },
        ContractSchema::of::<Error>(Contract::Serialize, "$.abi.error", Some("Error"))?,
        [
            exports::input_ptr(),
            exports::output_ptr(),
            exports::contract_ptr(),
            exports::contract_len(),
        ],
        [
            (
                "configureGrammar",
                exports::configure_grammar()
                    .operation(Input::Json, Output::Configuration)
                    .native()
                    .request_schema("GrammarConfiguration"),
            ),
            (
                "parse",
                exports::parse()
                    .operation(Input::Text, Output::Document)
                    .native(),
            ),
            (
                "parseWithSyntax",
                exports::parse_with_syntax()
                    .operation(Input::Text, Output::Syntax)
                    .native()
                    .response_schema("SyntaxRecords"),
            ),
        ],
    )?;

    let grammar_catalog =
        ContractSchema::of::<GrammarCatalog>(Contract::Serialize, "$.grammarCatalog", None)?;
    let mut parser = ParserContract::new(abi, grammar_catalog);
    parser.request::<GrammarConfiguration>("GrammarConfiguration")?;
    parser.response::<SyntaxRecords>("SyntaxRecords")?;

    Ok(parser)
}
