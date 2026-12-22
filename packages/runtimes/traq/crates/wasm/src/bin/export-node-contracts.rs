#[path = "../memory.rs"]
mod memory;
#[path = "../node_metadata.rs"]
mod node_metadata;
#[path = "../processing_exports.rs"]
mod processing_exports;

#[cfg(test)]
#[path = "../node_contract_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "../compatibility_tests.rs"]
mod compatibility_tests;

use markdown_contract_export::{
    ArtifactContract, Direction, GrammarCatalogContract, Input, Operation, Output, Provenance,
    WasmExport, schema, write,
};
use markdown_runtime_abi_wasm::{
    WasmLimits,
    contracts::{ParserContract, parser_contract},
};
use schemars::generate::Contract;
use traq_markdown_grammar::bindings::{GrammarCatalog, syntax_catalog};
use traq_markdown_processing::extraction::{MessageExtraction, MessageExtractorOptions};
use traq_markdown_processing::presets::traq::embedding::ReferenceEmbeddingPlan;
use traq_markdown_processing::rendering::PlainTextRendererOptions;
use traq_markdown_wire::nodes;

mod exports {
    use markdown_contract_export::wasm_export_descriptors;

    super::processing_exports::processing_wasm_exports!(wasm_export_descriptors);
}

fn main() -> markdown_contract_export::Result<()> {
    let directory = std::env::args_os()
        .nth(1)
        .ok_or("Pass the output directory")?;
    // Check that metadata and codec registrations agree before writing bindings.
    let _ = nodes::codec();

    let ParserContract {
        abi,
        mut directions,
        mut schemas,
        grammar_catalog,
    } = parser_contract()?;

    directions.extend([
        ("MessageExtractorOptions".into(), Direction::Request),
        ("PlainTextRendererOptions".into(), Direction::Request),
        ("MessageExtraction".into(), Direction::Response),
        ("ReferenceEmbeddingPlan".into(), Direction::Response),
        ("Text".into(), Direction::Response),
        ("DocumentProjections".into(), Direction::Request),
        ("ProjectionOptions".into(), Direction::Request),
    ]);

    schemas.extend([
        (
            "MessageExtractorOptions".into(),
            schema::<MessageExtractorOptions>(Contract::Deserialize),
        ),
        (
            "PlainTextRendererOptions".into(),
            schema::<PlainTextRendererOptions>(Contract::Deserialize),
        ),
        (
            "MessageExtraction".into(),
            schema::<MessageExtraction>(Contract::Serialize),
        ),
        (
            "ReferenceEmbeddingPlan".into(),
            schema::<ReferenceEmbeddingPlan>(Contract::Serialize),
        ),
        ("Text".into(), schema::<String>(Contract::Serialize)),
        (
            "DocumentProjections".into(),
            schema::<traq_markdown_wire::DocumentProjections>(Contract::Deserialize),
        ),
        (
            "ProjectionOptions".into(),
            schema::<traq_markdown_wire::ProjectionOptions>(Contract::Deserialize),
        ),
    ]);

    let operations = processing_operations();
    let manifest = ArtifactContract {
        source_text: traq_markdown_wire::binary::SOURCE_TEXT_LAYOUT,
        processing_operations: operations.iter().map(|(name, _)| *name).collect(),
        contract_id: env!("MARKDOWN_CONTRACT_ID").into(),
        provenance: Provenance {
            source_fingerprint: env!("MARKDOWN_SOURCE_FINGERPRINT").into(),
        },
        abi: abi.with_operations(operations)?,
        directions,
        processing: schemas,
        grammar_catalog: GrammarCatalogContract {
            schema: grammar_catalog,
            value: serde_json::to_value(GrammarCatalog::from(syntax_catalog()))?,
        },
        limits: WasmLimits {
            wire: traq_markdown_wire::limits::metadata(),
            memory_bytes: memory::MEMORY_BYTES,
        },
        nodes: node_metadata::export()?.nodes,
    };

    write(directory, &manifest)
}

fn projection_operation(export: WasmExport, input: Input) -> Operation {
    export
        .operation(input, Output::Processing)
        .projection_response("extract", "MessageExtraction")
        .projection_response("plainText", "Text")
        .projection_response("planReferenceEmbedding", "ReferenceEmbeddingPlan")
        .projection_response("unembedReferences", "Text")
}

fn processing_operations() -> [(&'static str, Operation); 8] {
    [
        (
            "configureExtractor",
            exports::configure_extractor()
                .operation(Input::Json, Output::Configuration)
                .request_schema("MessageExtractorOptions"),
        ),
        (
            "configureRenderer",
            exports::configure_renderer()
                .operation(Input::Json, Output::Configuration)
                .request_schema("PlainTextRendererOptions"),
        ),
        (
            "extract",
            exports::extract()
                .operation(Input::Document, Output::Extraction)
                .response_schema("MessageExtraction"),
        ),
        (
            "render",
            exports::render().operation(Input::Document, Output::Text),
        ),
        (
            "projectDocument",
            projection_operation(exports::project_document(), Input::Json)
                .request_schema("DocumentProjections"),
        ),
        (
            "prepareParser",
            exports::prepare_parser()
                .operation(Input::Json, Output::Configuration)
                .request_schema("ProjectionOptions"),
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
