mod implementation {
    pub(super) use crate::{
        buffers::{input_ptr, output_ptr},
        contract::{contract_len, contract_ptr},
        grammar::configure_grammar,
        parse, parse_with_syntax,
        projections::{configure_processor, drop_parser, parse_prepared, prepare_parser, process},
    };
}

macro_rules! export_functions {
    ($(fn $name:ident($($arg:ident: $param:ty),*) -> $result:ty;)*) => {
        $(
            #[unsafe(no_mangle)]
            pub extern "C" fn $name($($arg: $param),*) -> $result {
                implementation::$name($($arg),*)
            }
        )*
    };
}

markdown_runtime_abi_wasm::parser_wasm_exports!(export_functions);
crate::processing_exports::processing_wasm_exports!(export_functions);
