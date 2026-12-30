mod block;
mod inline;

use crate::rules;
pub use markdown_extensions_contracts::{BlockMath, InlineMath};
use markdown_parser::grammar::SyntaxPlugin;
use markdown_parser::rules::block::BlockRule;
use markdown_parser::rules::inline::InlineRule;
use std::sync::LazyLock;

fn inline_rule() -> InlineRule {
    InlineRule::new(b"$", inline::parse).identified_by(rules::INLINE_MATH)
}

fn block_rule() -> BlockRule {
    BlockRule::new(block::parse)
        .identified_by(rules::BLOCK_MATH)
        .interrupts(|probe| block::opening(probe.line).is_some())
}

pub fn plugin() -> &'static SyntaxPlugin {
    static PLUGIN: LazyLock<SyntaxPlugin> = LazyLock::new(|| {
        let mut plugin = SyntaxPlugin::new(&markdown_extensions_contracts::declarations().math);
        plugin.add(inline_rule());
        plugin.add(block_rule());
        plugin
    });

    &PLUGIN
}
