pub use markdown_grammar_adapter::{parse, parse_with_syntax};
use markdown_runtime_wire::Error;
use traq_markdown_grammar::{CompiledRules, syntax_catalog};

pub fn compile(source: &str) -> Result<CompiledRules, Error> {
    markdown_grammar_adapter::compile(syntax_catalog(), source)
}
