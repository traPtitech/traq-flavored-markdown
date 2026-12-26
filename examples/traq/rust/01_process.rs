use traq_markdown::{
    MessageExtractor, MessageExtractorOptions, PlainTextRenderer, PlainTextRendererOptions,
    Runtime, v1,
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let origin = "https://q.example.test";
    let source =
        format!("**Release notes**\n\n{origin}/files/00000000-0000-0000-0000-000000000001");

    let grammar = Runtime::new().compile(&v1())?;

    let extractor = MessageExtractor::new(MessageExtractorOptions {
        origin: origin.into(),
    })?;

    let renderer = PlainTextRenderer::new(PlainTextRendererOptions {
        origin: origin.into(),
        ..PlainTextRendererOptions::default()
    })?;

    let parser = grammar.with_output((renderer, extractor))?;
    let (text, message) = parser.parse(&source)?;

    println!("Message Markdown: {}", message.message_markdown);
    println!("Attachments: {:?}", message.attachments);
    println!("Plain text: {text}");

    Ok(())
}
