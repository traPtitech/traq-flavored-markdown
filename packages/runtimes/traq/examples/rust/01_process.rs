use traq_markdown_grammar::presets;
use traq_markdown_processing::pipeline::{Processor, ProcessorOptions};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let origin = "https://q.example.test";
    let source =
        format!("**Release notes**\n\n{origin}/files/00000000-0000-0000-0000-000000000001");
    let parser = presets::traq::v1::parser();
    let processor = Processor::new(ProcessorOptions {
        origin: origin.into(),
        ..ProcessorOptions::default()
    })?;

    let document = parser.parse(&source)?;
    let result = processor.process(&document)?;
    println!("Attachments: {:?}", result.extraction.attachments);
    println!("Plain text: {}", result.plain_text);

    Ok(())
}
