use markdown_extensions_contracts::{BlockMath, InlineMath};
use markdown_renderer::{Output, RenderPlugin, Result};
use std::sync::LazyLock;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Style {
    #[default]
    Tex,
    DelimitedTex,
}

impl Style {
    fn render(self, tex: &str, delimiter: &str, output: &mut Output<'_>) -> Result<()> {
        match self {
            Self::Tex => output.push(tex),
            Self::DelimitedTex => {
                output.push(delimiter)?;
                output.push(tex)?;
                output.push(delimiter)
            }
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Options {
    pub style: Style,
}

pub fn plugin() -> RenderPlugin {
    static PLUGIN: LazyLock<RenderPlugin> =
        LazyLock::new(|| build(Options::default()).expect("valid math text plugin"));

    PLUGIN.clone()
}

pub fn plugin_with_options(options: Options) -> RenderPlugin {
    build(options).expect("valid math text plugin")
}

fn build(options: Options) -> Result<RenderPlugin> {
    let mut math = RenderPlugin::new(&markdown_extensions_contracts::declarations().math);

    math.on::<InlineMath>(move |formula, _, _, output| {
        options.style.render(&formula.tex, "$", output)
    })?;

    math.on::<BlockMath>(move |formula, _, _, output| {
        options.style.render(&formula.tex, "$$", output)?;
        output.push("\n")
    })?;

    Ok(math)
}
