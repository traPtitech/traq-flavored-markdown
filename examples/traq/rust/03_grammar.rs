use traq_markdown::{
    CompiledGrammar, GrammarBuilder, ast, compile,
    syntax::{commonmark, extensions::math},
    v1,
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let standard = compile(&v1())?;
    let mut draft = v1::builder();
    draft.remove_plugin(math::plugin())?;
    let without_math = CompiledGrammar::new(&draft.build()?);

    let syntax = commonmark::Syntax::new();
    let mut core = GrammarBuilder::new();
    core.add(&syntax.core)?;

    let mut with_math = core.clone();
    with_math.add(math::plugin())?;

    let mut with_emphasis = core;
    with_emphasis.add(&syntax.emphasis)?;

    let core_with_math = CompiledGrammar::new(&with_math.build()?);
    let core_with_emphasis = CompiledGrammar::new(&with_emphasis.build()?);

    for (label, grammar, source) in [
        ("traQ v1", standard, "$x^2$"),
        ("traQ v1 without math", without_math, "$x^2$"),
        ("Core with math", core_with_math, "$x^2$"),
        ("Core with emphasis", core_with_emphasis, "**hello**"),
    ] {
        let document = grammar.with_output(ast())?.parse_inline(source)?;
        let node = document.children().next().unwrap();
        println!("{label}: {}", node.payload_type_name());
    }

    Ok(())
}
