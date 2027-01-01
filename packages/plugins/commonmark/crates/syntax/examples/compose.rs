use markdown_commonmark_syntax::{Syntax, html, rules};
use markdown_parser::GrammarBuilder;
use markdown_parser::Parser;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let syntax = Syntax::default();
    let mut builder = GrammarBuilder::new();

    syntax.register(&mut builder)?;
    builder.add(html::plugin())?;

    builder.before_id(rules::HTML_INLINE, rules::ENTITY)?;
    builder.before_id(rules::HTML_BLOCK, rules::HEADING)?;

    let parser = Parser::new(&builder.build()?);

    // Only CommonMark and the generic parser are linked; no traQ distribution.
    let document = parser.parse("# hello\n\n<b>world</b>")?;

    println!("{} top-level nodes", document.children().count());

    Ok(())
}
