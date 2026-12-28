pub use markdown_runtime::{parse, parse_with_syntax};
use markdown_runtime_wire::Error;
use traq_markdown_grammar::{CompiledRules, bindings::syntax_catalog};

pub fn compile(source: &str) -> Result<CompiledRules, Error> {
    markdown_runtime::compile(syntax_catalog(), source)
}
