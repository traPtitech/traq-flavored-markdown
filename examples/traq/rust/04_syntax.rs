use traq_markdown::{Runtime, ast, v1};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let source = "**こんにちは**";
    let grammar = Runtime::new().compile(&v1())?;
    let parser = grammar.with_output(ast().with_syntax())?;
    let parsed = parser.parse_inline(source)?;
    let root = parsed.first_child().unwrap();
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
