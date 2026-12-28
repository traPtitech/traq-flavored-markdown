use traq_markdown::{Output, Runtime, ast, output::prepared, v1};

fn excess_bytes(limit: &str) -> impl Output<Value = usize> + Clone {
    prepared(
        move || limit.parse::<usize>(),
        |limit, document| Ok(document.source().len().saturating_sub(*limit)),
    )
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let runtime = Runtime::new();
    let grammar = runtime.compile(&v1())?;
    let excess = excess_bytes("4").shared();
    let fits = excess.clone().map(|bytes| bytes == 0);
    let output = (excess, fits);

    let parser = grammar.with_output(&output)?;
    assert_eq!(parser.parse("🦀")?, (0, true));
    assert_eq!(parser.parse("🦀!")?, (1, false));

    let document = grammar.with_output(ast())?.parse("🦀!")?;
    let processor = runtime.prepare(output)?;
    assert_eq!(processor.process(&document)?, (1, false));

    Ok(())
}
