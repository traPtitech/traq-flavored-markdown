use crate::{
    Document, MessageExtraction, MessageExtractorOptions, PlainTextRendererOptions, ProcessingError,
};
use markdown_output::{Error, Evaluation, Output, Preparation, PreparedOutput};
use traq_markdown_processing::{extraction::MessageExtractor, rendering::PlainTextRenderer};

pub fn plain_text(options: PlainTextRendererOptions) -> impl Output<Value = String> + Clone {
    Consumer {
        options,
        create: PlainTextRenderer::new,
        evaluate: PlainTextRenderer::render,
    }
}

pub fn extract_message(
    options: MessageExtractorOptions,
) -> impl Output<Value = MessageExtraction> + Clone {
    Consumer {
        options,
        create: MessageExtractor::new,
        evaluate: MessageExtractor::extract,
    }
}

#[derive(Clone)]
struct Consumer<O, C, T> {
    options: O,
    create: fn(O) -> Result<C, ProcessingError>,
    evaluate: fn(&C, &Document) -> Result<T, ProcessingError>,
}

impl<O, C, T> Output for Consumer<O, C, T> {
    type Value = T;
    type Prepared = PreparedConsumer<C, T>;

    fn prepare(self, _: &mut Preparation) -> Result<Self::Prepared, Error> {
        Ok(PreparedConsumer {
            consumer: (self.create)(self.options).map_err(Error::output)?,
            evaluate: self.evaluate,
        })
    }
}

struct PreparedConsumer<C, T> {
    consumer: C,
    evaluate: fn(&C, &Document) -> Result<T, ProcessingError>,
}

impl<C, T> PreparedOutput for PreparedConsumer<C, T> {
    type Value = T;

    fn evaluate(&self, evaluation: &mut Evaluation<'_>) -> Result<T, Error> {
        (self.evaluate)(&self.consumer, evaluation.document()).map_err(Error::output)
    }
}
