use traq_markdown::{
    MessageExtractor, MessageExtractorOptions, PlainTextRenderer, PlainTextRendererOptions, v1,
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let origin = "https://q.example.test";
    let source =
        format!("**Release notes**\n\n{origin}/files/00000000-0000-0000-0000-000000000001");

    let parser = v1::parser();

    let extractor = MessageExtractor::new(MessageExtractorOptions {
        origin: origin.into(),
    })?;

    let renderer = PlainTextRenderer::new(PlainTextRendererOptions {
        origin: origin.into(),
        ..PlainTextRendererOptions::default()
    })?;

    let document = parser.parse(&source)?;
    let message = extractor.extract(&document)?;

    println!("Message Markdown: {}", message.message_markdown);
    println!("Attachments: {:?}", message.attachments);
    println!("Plain text: {}", renderer.render(&document)?);

    Ok(())
}
