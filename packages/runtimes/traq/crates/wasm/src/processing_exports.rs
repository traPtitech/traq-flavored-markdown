macro_rules! processing_wasm_exports {
    ($declare:ident) => {
        $declare! {
            fn configure_extractor() -> u32;
            fn configure_renderer() -> u32;
            fn configure_processor() -> u32;
            fn process() -> u32;
            fn extract() -> u32;
            fn render() -> u32;
            fn project_document(mode: u32) -> u32;
            fn prepare_parser(id: u32) -> u32;
            fn parse_prepared(id: u32, mode: u32) -> u32;
            fn drop_parser(id: u32) -> u32;
        }
    };
}

pub(crate) use processing_wasm_exports;
