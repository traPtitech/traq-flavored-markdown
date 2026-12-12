//! A configured pipeline keeps parsing and related consumers on one native tree.
use crate::{
    abi::{self, ProcessorConfiguration},
    buffers::IO,
    grammar,
};
use markdown_runtime_protocol::abi::Error;
use serde::Serialize;
use std::cell::RefCell;
use traq_markdown_grammar::Grammar;
use traq_markdown_processing::pipeline::{ProcessingResult, Processor};

struct Pipeline {
    grammar: Grammar,
    processor: Processor,
}

thread_local! { static PIPELINE: RefCell<Option<Pipeline>> = const { RefCell::new(None) }; }

#[derive(Serialize)]
struct ProcessedDocument<'a> {
    document: markdown_codec::SerializableDocument<'a, 'a>,
    #[serde(flatten)]
    processing: ProcessingResult,
}

#[unsafe(no_mangle)]
pub extern "C" fn configure_processor() -> u32 {
    IO.with_borrow_mut(|io| {
        let result = (|| {
            let config: ProcessorConfiguration =
                serde_json::from_str(io.source()?).map_err(Error::request)?;

            let grammar = grammar::compile(&config.grammar).map_err(|mut error| {
                if let Some(path) = error.path.take() {
                    error.path = Some(format!("$.grammar{}", &path[1..]).into());
                }

                error
            })?;

            let processor = Processor::new(config.options).map_err(abi::processing_error)?;
            PIPELINE.set(Some(Pipeline { grammar, processor }));
            Ok::<_, Error>(abi::configured())
        })();

        io.reply(&result);
        io.output_len()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn process(mode: u32) -> u32 {
    IO.with_borrow_mut(|io| {
        let result = (|| {
            let source = io.source()?;

            PIPELINE.with_borrow(|pipeline| {
                let pipeline = pipeline.as_ref().ok_or_else(Error::not_configured)?;
                let document = grammar::parse(&pipeline.grammar, source, mode.try_into()?)?;

                let processing = pipeline
                    .processor
                    .process(&document)
                    .map_err(abi::processing_error)?;

                Ok::<_, Error>((document, processing))
            })
        })();

        match result {
            Ok((document, processing)) => {
                let result = crate::nodes::codec()
                    .serialization_view(&document, Default::default())
                    .map_err(Error::encoding)
                    .map(|document| ProcessedDocument {
                        document,
                        processing,
                    });

                io.reply(&result);
            }

            Err(error) => {
                io.reply::<()>(&Err(error));
            }
        }

        io.output_len()
    })
}
