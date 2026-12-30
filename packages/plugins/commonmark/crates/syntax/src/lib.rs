#![forbid(unsafe_code)]

pub mod blocks;
mod destination;
pub mod html;
pub mod inlines;
mod references;
pub mod rules;

use markdown_parser::{BuildError, GrammarBuilder, SyntaxPlugin};
use std::sync::LazyLock;

// Independently constructed link and image plugins must share the same rule anchors.
static REFERENCES: LazyLock<SyntaxPlugin> = LazyLock::new(|| {
    let mut plugin = SyntaxPlugin::new(&markdown_commonmark_contracts::declarations().references);
    plugin.add(&*blocks::DEFINITION).add(&*inlines::CLOSE);
    plugin
});

macro_rules! define_syntax {
    (block: [$($block:ident),+], inline: [$($inline:ident),+]) => {
        /// CommonMark plugins and their individual rule anchors for native composition.
        pub struct Syntax {
            pub core: SyntaxPlugin,
            $(pub $block: SyntaxPlugin,)+
            $(pub $inline: SyntaxPlugin,)+
            pub inline: inlines::Rules,
            pub block: blocks::Rules,
        }

        impl Syntax {
            pub fn new() -> Self {
                let declarations = markdown_commonmark_contracts::declarations();
                let inline = inlines::rules();
                let block = blocks::rules();

                let mut core = SyntaxPlugin::new(&declarations.core);
                core.block_policy(blocks::CommonmarkBlocks);
                core.text(|value| markdown_commonmark_contracts::Text { value });
                core.add(&block.blank).add(&block.paragraph);

                let mut syntax = Self {
                    core,
                    $($block: SyntaxPlugin::from_rule(&declarations.$block, &block.$block),)+
                    $($inline: SyntaxPlugin::from_rule(&declarations.$inline, &inline.$inline),)+
                    inline,
                    block,
                };

                syntax.link.require(&REFERENCES);
                syntax.image.require(&REFERENCES);

                syntax
            }

            /// The optional syntax features sharing the core node contracts.
            pub fn features(&self) -> impl DoubleEndedIterator<Item = &SyntaxPlugin> {
                [
                    $(&self.$block,)+
                    $(&self.$inline,)+
                ].into_iter()
            }
        }
    };
}

markdown_commonmark_contracts::syntax_features!(define_syntax);

impl Syntax {
    /// Register the default syntax with raw HTML kept as a separate opt-in plugin.
    pub fn register(&self, builder: &mut GrammarBuilder) -> Result<(), BuildError> {
        let mut next = builder.clone();

        // Register the reference definition before ordinary block openers.
        next.add(&self.link)?;
        next.add(&self.core)?;

        for feature in self.features().filter(|feature| !feature.same(&self.link)) {
            next.add(feature)?;
        }

        *builder = next;
        Ok(())
    }
}

impl Default for Syntax {
    fn default() -> Self {
        Self::new()
    }
}
