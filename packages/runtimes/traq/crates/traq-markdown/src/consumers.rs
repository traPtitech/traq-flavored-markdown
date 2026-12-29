use crate::{MessageExtraction, MessageExtractorOptions, PlainTextRendererOptions};
use markdown_output::{Output, prepared};
use traq_markdown_processing::{extraction::MessageExtractor, rendering::PlainTextRenderer};

pub fn plain_text(options: PlainTextRendererOptions) -> impl Output<Value = String> + Clone {
    prepared(
        move || PlainTextRenderer::new(options),
        PlainTextRenderer::render,
    )
}

pub fn extract_message(
    options: MessageExtractorOptions,
) -> impl Output<Value = MessageExtraction> + Clone {
    prepared(
        move || MessageExtractor::new(options),
        MessageExtractor::extract,
    )
}
