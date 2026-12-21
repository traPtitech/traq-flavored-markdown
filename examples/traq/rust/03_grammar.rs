use traq_markdown::{
    GrammarBuilder,
    syntax::{commonmark, extensions::math},
    v1,
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let standard = v1::parser();
    let mut draft = v1::builder();
    draft.remove_plugin(math::plugin())?;
    let without_math = draft.build_parser()?;

    let mut draft = GrammarBuilder::new();
    draft.add(&commonmark::Syntax::new().plugin)?;
    draft.add(math::plugin())?;
    let commonmark_with_math = draft.build_parser()?;

    for (label, parser) in [
        ("traQ v1", standard),
        ("traQ v1 without math", without_math),
        ("CommonMark with math", commonmark_with_math),
    ] {
        let document = parser.parse_inline("$x^2$")?;
        let is_math = document
            .children()
            .next()
            .unwrap()
            .payload::<math::InlineMath>()
            .is_some();

        println!("{label}: inline math = {is_math}");
    }

    Ok(())
}
