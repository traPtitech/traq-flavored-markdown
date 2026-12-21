use traq_markdown::v1;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let source = "**こんにちは**";
    let parser = v1::parser();
    let parsed = parser.parse_inline_with_syntax(source)?;
    let root = parsed.document().first_child().unwrap();
    let facts = parsed
        .syntax_for(root)
        .expect("strong emphasis source facts");

    for span in &facts.content {
        println!("Content: {:?}", &source[span.start..span.end]);
    }

    for marker in &facts.markers {
        for span in marker.spans() {
            println!("Marker: {:?}", &source[span.start..span.end]);
        }
    }

    Ok(())
}
