use traq_markdown::{Runtime, ast, nodes::extensions::InlineMath, v1};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let grammar = Runtime::new().compile(&v1())?;
    let parser = grammar.with_output(ast())?;
    let source = "# Hello\n\n:wave:";
    let document = parser.parse(source)?;

    for block in document.children() {
        let span = block.span();
        println!(
            "Block {}..{}: {}",
            span.start,
            span.end,
            &source[span.start..span.end]
        );
    }

    let inline = parser.parse_inline("$x^2$")?;

    for node in inline.children() {
        if let Some(math) = node.payload::<InlineMath>() {
            println!("Inline math TeX: {}", math.tex);
        }
    }

    Ok(())
}
