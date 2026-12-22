use crate::{
    Document, MessageExtraction, MessageExtractorOptions, PlainTextRendererOptions, ProcessingError,
};
use markdown_runtime::output::{Error, Evaluation, Output, Preparation, PreparedOutput};
use traq_markdown_processing::{extraction, rendering};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct PlainTextRenderer(rendering::PlainTextRenderer);

impl PlainTextRenderer {
    pub fn new(options: PlainTextRendererOptions) -> Result<Self, ProcessingError> {
        rendering::PlainTextRenderer::new(options).map(Self)
    }

    pub fn render(&self, document: &Document) -> Result<String, ProcessingError> {
        self.0.render(document)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct MessageExtractor(extraction::MessageExtractor);

impl MessageExtractor {
    pub fn new(options: MessageExtractorOptions) -> Result<Self, ProcessingError> {
        extraction::MessageExtractor::new(options).map(Self)
    }

    pub fn extract(&self, document: &Document) -> Result<MessageExtraction, ProcessingError> {
        self.0.extract(document)
    }
}

macro_rules! consumer {
    ($consumer:ty, $value:ty, $method:ident) => {
        impl Output for $consumer {
            type Value = $value;
            type Prepared = Self;

            fn prepare(self, _: &mut Preparation) -> Result<Self, Error> {
                Ok(self)
            }
        }

        impl PreparedOutput for $consumer {
            type Value = $value;

            fn evaluate(&self, evaluation: &mut Evaluation) -> Result<Self::Value, Error> {
                self.$method(evaluation.document()).map_err(Error::output)
            }
        }
    };
}

consumer!(PlainTextRenderer, String, render);
consumer!(MessageExtractor, MessageExtraction, extract);
