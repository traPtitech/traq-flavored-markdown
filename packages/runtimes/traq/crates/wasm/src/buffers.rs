use markdown_runtime_wire::{Error, ErrorCode};
use serde::Serialize;
use std::cell::RefCell;
use traq_markdown_processing_service::Output;
use traq_markdown_processing_service::limits::MAX_INPUT;

#[derive(Default)]
pub struct Buffers {
    input: Vec<u8>,
    output: Output,
    requested: Option<usize>,
}

thread_local! {
    pub static IO: RefCell<Buffers> = const { RefCell::new(Buffers {
        input: Vec::new(),
        output: Output::new(),
        requested: None,
    }) };
}

impl Buffers {
    pub(super) fn reply<T: Serialize>(&mut self, result: &Result<T, Error>) -> bool {
        self.output.reply(result)
    }

    pub(super) fn reply_document(&mut self, result: Result<markdown_ast::Document, Error>) {
        self.output.reply_document(result, false);
    }

    pub(super) fn reply_with_syntax(
        &mut self,
        result: Result<traq_markdown_grammar::ParsedSyntax, Error>,
    ) {
        self.output.reply_with_syntax(result, false);
    }

    pub(super) fn reply_binary(&mut self, result: Result<Vec<u8>, Error>) {
        self.output.reply_binary(result);
    }

    pub(crate) fn output_len(&self) -> u32 {
        self.output.as_bytes().len() as u32
    }

    pub fn document(&self) -> Result<markdown_ast::Document, Error> {
        traq_markdown_processing_service::binary::decode(self.input()?)
    }

    pub fn source(&self) -> Result<&str, Error> {
        traq_markdown_processing_service::source(self.input()?)
    }

    fn input(&self) -> Result<&[u8], Error> {
        let Some(requested) = self.requested else {
            return Err(Error::new(
                ErrorCode::InvalidRequest,
                "input buffer is not initialized",
            ));
        };

        if requested > MAX_INPUT {
            return Err(Error::limit("input_bytes", MAX_INPUT, Some(requested)));
        }

        Ok(&self.input)
    }
}

pub(super) fn input_ptr(len: u32) -> u32 {
    IO.with_borrow_mut(|io| {
        io.output.clear();
        io.input.clear();
        io.requested = Some(len as usize);

        if len as usize > MAX_INPUT {
            return 0;
        }

        io.input.reserve((len as usize).max(1));
        io.input.resize(len as usize, 0);
        io.input.as_mut_ptr() as u32
    })
}

pub(super) fn output_ptr() -> u32 {
    IO.with_borrow(|io| io.output.as_bytes().as_ptr() as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn oversized_input_retains_the_attempted_length_until_the_next_request() {
        let len = MAX_INPUT as u32 + 1;
        assert_eq!(input_ptr(len), 0);

        IO.with_borrow(|io| {
            let error = io.source().unwrap_err();
            assert!(matches!(error.code, ErrorCode::ResourceLimit));
            assert_eq!(error.resource.as_deref(), Some("input_bytes"));
            assert_eq!(error.limit, Some(MAX_INPUT as u32));
            assert_eq!(error.actual, Some(len));
        });

        input_ptr(0);
        IO.with_borrow(|io| assert_eq!(io.source().unwrap(), ""));
    }
}
