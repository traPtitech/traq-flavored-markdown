use crate::{buffers::IO, contract, projections::Projections};
use markdown_runtime_wire::Error;
use std::cell::RefCell;
use traq_markdown_grammar::CompiledRules;

struct Session {
    grammar: CompiledRules,
    projections: Projections,
}

thread_local! { static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) }; }

pub(super) fn with_grammar<T>(
    f: impl FnOnce(&CompiledRules) -> Result<T, Error>,
) -> Result<T, Error> {
    SESSION.with_borrow(|session| f(&session.as_ref().ok_or_else(Error::not_configured)?.grammar))
}

pub(super) fn with_projections<T>(
    f: impl FnOnce(&CompiledRules, &mut Projections) -> Result<T, Error>,
) -> Result<T, Error> {
    SESSION.with_borrow_mut(|session| {
        let session = session.as_mut().ok_or_else(Error::not_configured)?;
        f(&session.grammar, &mut session.projections)
    })
}

pub(super) fn configure_grammar() -> u32 {
    IO.with_borrow_mut(|io| {
        let result = (|| {
            let grammar = traq_markdown_processing_service::compile(io.source()?)?;
            SESSION.set(Some(Session {
                grammar,
                projections: Projections::default(),
            }));

            Ok(contract::configured())
        })();

        io.reply(&result);
        io.output_len()
    })
}
