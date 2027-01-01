use crate::generated_contract::CONTRACT_ID;
use markdown_runtime_wire::limits::WireLimits;
use serde::Serialize;
use traq_markdown_grammar::{GrammarCatalog, syntax_catalog};
use traq_markdown_processing_service::limits;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct NativeContract {
    layout: &'static [(String, traq_markdown_processing_service::binary::Layout)],
    source_text: traq_markdown_processing_service::SourceTextLayout,
    contract_id: &'static str,
    catalog: GrammarCatalog,
    limits: WireLimits,
}

pub(super) fn metadata() -> NativeContract {
    NativeContract {
        contract_id: CONTRACT_ID,
        layout: traq_markdown_processing_service::binary::layout(),
        source_text: traq_markdown_processing_service::SOURCE_TEXT_LAYOUT,
        catalog: GrammarCatalog::from(syntax_catalog()),
        limits: limits::metadata(),
    }
}
