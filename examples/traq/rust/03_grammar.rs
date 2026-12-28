use traq_markdown::{
    Runtime, ast, minimal,
    plugins::{commonmark, extensions, traq},
    v1,
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let runtime = Runtime::new();
    let standard = v1();
    let core = minimal();
    let without_math = standard.without(extensions::math());
    let with_math = core.with(extensions::math());
    let with_emphasis = core.with(commonmark::emphasis());

    let spoiler = traq::spoiler(traq::SpoilerOptions {
        delimiter: Some(traq::SpoilerDelimiter::Bang),
    });

    for (label, grammar, source) in [
        ("traQ v1", standard, "$x^2$"),
        ("traQ v1 without math", without_math, "$x^2$"),
        ("Core with math", with_math, "$x^2$"),
        ("Core with emphasis", with_emphasis, "**hello**"),
        ("Core with spoilers", core.with(spoiler), "!!secret!!"),
    ] {
        let document = runtime
            .compile(&grammar)?
            .with_output(ast())?
            .parse_inline(source)?;
        let node = document.children().next().unwrap();
        println!("{label}: {}", node.payload_type_name());
    }

    Ok(())
}
