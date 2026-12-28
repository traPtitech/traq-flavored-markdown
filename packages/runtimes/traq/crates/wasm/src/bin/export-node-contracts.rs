#[path = "../memory.rs"]
mod memory;
#[path = "../node_metadata.rs"]
mod node_metadata;
#[path = "../processing_exports.rs"]
mod processing_exports;

#[cfg(test)]
#[path = "../node_contract_tests.rs"]
mod tests;

use markdown_contract_export::{
    ArtifactContract, GrammarCatalogContract, Input, Operation, Output, Provenance, WasmExport,
    write,
};
use markdown_runtime_abi_wasm::{
    WasmLimits,
    contracts::{ParserContract, parser_contract},
};
use std::{fs, path::Path};
use traq_markdown_grammar::bindings::{GrammarCatalog, syntax_catalog};
use traq_markdown_grammar::{commonmark, minimal, v1};
use traq_markdown_processing::extraction::{MessageExtraction, MessageExtractorOptions};
use traq_markdown_processing::presets::traq::embedding::ReferenceEmbeddingPlan;
use traq_markdown_processing::rendering::PlainTextRendererOptions;
use traq_markdown_wire::{ParserOptions, ProcessorOptions, nodes};

mod exports {
    use markdown_contract_export::wasm_export_descriptors;

    super::processing_exports::processing_wasm_exports!(wasm_export_descriptors);
}

fn main() -> markdown_contract_export::Result<()> {
    let directory = std::env::args_os()
        .nth(1)
        .ok_or("Pass the output directory")?;
    let directory = Path::new(&directory);
    let profiles = [
        ("minimal", minimal()),
        ("commonmark", commonmark()),
        ("v1", v1()),
    ];
    let mut recipes = std::collections::BTreeMap::new();

    for (name, grammar) in &profiles {
        grammar.builder(syntax_catalog())?.resolve()?;
        recipes.insert(name, grammar.configuration());
    }

    write(directory, &artifact_contract()?)?;
    fs::write(
        directory.join("recipes.json"),
        serde_json::to_vec_pretty(&recipes)?,
    )?;
    Ok(())
}

fn artifact_contract() -> markdown_contract_export::Result<
    ArtifactContract<WasmLimits, traq_markdown_wire::SourceTextLayout>,
> {
    // Check that metadata and codec registrations agree before writing bindings.
    let _ = nodes::codec();

    let mut parser = parser_contract()?;
    parser.request::<MessageExtractorOptions>("MessageExtractorOptions")?;
    parser.request::<PlainTextRendererOptions>("PlainTextRendererOptions")?;
    parser.request::<ParserOptions>("ParserOptions")?;
    parser.request::<ProcessorOptions>("ProcessorOptions")?;
    parser.response::<MessageExtraction>("MessageExtraction")?;
    parser.response::<ReferenceEmbeddingPlan>("ReferenceEmbeddingPlan")?;
    parser.response::<String>("Text")?;

    let ParserContract {
        document_format,
        abi,
        schemas,
        grammar_catalog,
    } = parser;

    let operations = processing_operations();
    Ok(ArtifactContract {
        document_format,
        source_text: traq_markdown_wire::SOURCE_TEXT_LAYOUT,
        processing_operations: operations.iter().map(|(name, _)| *name).collect(),
        processing_limits: [
            (
                "originBytes",
                traq_markdown_processing::MAX_ORIGIN_BYTES.try_into()?,
            ),
            (
                "projectionJobs",
                traq_markdown_wire::limits::MAX_PROJECTION_JOBS.try_into()?,
            ),
        ]
        .into(),
        contract_id: env!("MARKDOWN_CONTRACT_ID").into(),
        provenance: Provenance {
            source_fingerprint: env!("MARKDOWN_SOURCE_FINGERPRINT").into(),
        },
        abi: abi.with_operations(operations)?,
        processing: schemas,
        grammar_catalog: GrammarCatalogContract {
            schema: grammar_catalog,
            value: serde_json::to_value(GrammarCatalog::from(syntax_catalog()))?,
        },
        limits: WasmLimits {
            wire: traq_markdown_wire::limits::metadata(),
            memory_bytes: memory::MEMORY_BYTES,
        },
        payloads: node_metadata::export()?.resolve()?,
    })
}

fn projection_operation(export: WasmExport, input: Input) -> Operation {
    export
        .operation(input, Output::Processing)
        .native()
        .projection(
            "extract",
            Some("MessageExtractorOptions"),
            "MessageExtraction",
        )
        .projection("plainText", Some("PlainTextRendererOptions"), "Text")
        .projection("planReferenceEmbedding", None, "ReferenceEmbeddingPlan")
        .projection("unembedReferences", None, "Text")
}

fn processing_operations() -> [(&'static str, Operation); 5] {
    [
        (
            "configureProcessor",
            exports::configure_processor()
                .operation(Input::Json, Output::Configuration)
                .request_schema("ProcessorOptions")
                .native(),
        ),
        (
            "process",
            projection_operation(exports::process(), Input::Document),
        ),
        (
            "prepareParser",
            exports::prepare_parser()
                .operation(Input::Json, Output::Configuration)
                .request_schema("ParserOptions")
                .native(),
        ),
        (
            "parsePrepared",
            projection_operation(exports::parse_prepared(), Input::Text),
        ),
        (
            "dropParser",
            exports::drop_parser().operation(Input::Text, Output::Configuration),
        ),
    ]
}
