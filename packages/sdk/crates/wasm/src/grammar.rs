use super::buffers::IO;
use crate::abi::{self, Error, ErrorCode, ParseMode};
use std::cell::RefCell;
use traq_markdown_grammar::Grammar;
use traq_markdown_grammar::bindings;

thread_local! { static GRAMMAR: RefCell<Option<Grammar>> = const { RefCell::new(None) }; }

pub(super) fn with_grammar<T>(f: impl FnOnce(&Grammar) -> Result<T, Error>) -> Result<T, Error> {
    GRAMMAR.with_borrow(|grammar| f(grammar.as_ref().ok_or_else(Error::not_configured)?))
}

pub fn parse(
    grammar: &Grammar,
    source: &str,
    mode: ParseMode,
) -> Result<markdown_ast::Document, Error> {
    let parser = traq_markdown_grammar::Parser::new(grammar);

    match mode {
        ParseMode::Document => parser.parse(source).map_err(Error::from),
        ParseMode::Inline => parser.parse_inline(source).map_err(Error::from),
    }
}

/// Resolve the version in the Rust distribution, then configure this parser.
#[unsafe(no_mangle)]
pub extern "C" fn configure() -> u32 {
    IO.with_borrow_mut(|io| {
        let result = (|| -> Result<_, Error> {
            let source = io.source()?;

            let grammar = bindings::grammar(source)
                .map_err(|error| Error::new(ErrorCode::UnknownPreset, error))?;

            GRAMMAR.set(Some(grammar));
            Ok(abi::configured())
        })();

        io.reply(&result);
        io.output_len()
    })
}
