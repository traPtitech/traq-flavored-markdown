use markdown_renderer::RenderPresetBuilder;
use markdown_renderer::Renderer;
use markdown_traq_contracts::Spoiler;
use traq_markdown_grammar::Preset;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut builder = RenderPresetBuilder::new();

    for plugin in [
        markdown_commonmark_text::plugin(),
        markdown_commonmark_text::html::plugin(),
        markdown_extensions_text::math::plugin(),
        markdown_extensions_text::table::plugin(),
        markdown_extensions_text::mark::plugin(),
        markdown_extensions_text::strikethrough::plugin(),
        markdown_traq_text::references::plugin(),
        markdown_traq_text::stamp::plugin(),
        markdown_traq_text::spoiler::plugin(),
        markdown_traq_text::spacing::plugin(),
    ] {
        builder.add(&plugin)?;
    }

    let original = Renderer::new(&builder.clone().build()?);

    // Customize one type while keeping the original renderer valid.
    let mut spoiler = markdown_traq_text::spoiler::plugin();
    let registration = builder.registration(&spoiler).expect("preset spoiler");
    builder.remove(&registration)?;
    spoiler.replace::<Spoiler>(|_, _, _, output| output.push("[非表示]"))?;
    builder.add(&spoiler)?;
    let customized = Renderer::new(&builder.build()?);

    let parser = Preset::TraqV1.parser();
    let document = parser.parse("**こんにちは** !!秘密!! :stamp:")?;
    let original = original.render(&document).map_err(|error| error.code())?;
    let customized = customized.render(&document).map_err(|error| error.code())?;

    assert_eq!(original.trim(), "こんにちは ██ :stamp:");
    assert_eq!(customized.trim(), "こんにちは [非表示] :stamp:");
    println!("{original}{customized}");
    Ok(())
}
