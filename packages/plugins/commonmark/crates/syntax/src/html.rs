mod block;
mod tags;

use crate::rules;
use markdown_parser::AnyPayload;
use markdown_parser::grammar::SyntaxPlugin;
use markdown_parser::rules::block::BlockRule;
use markdown_parser::rules::inline::InlineMatch;
use markdown_parser::rules::inline::InlineRule;
use std::sync::LazyLock;

fn block_rule() -> BlockRule {
    BlockRule::new(block::parse)
        .identified_by(rules::HTML_BLOCK)
        .interrupts(|probe| block::start(probe.line).is_some_and(block::HtmlBlockKind::interrupts))
}

fn inline_rule() -> InlineRule {
    InlineRule::new(b"<", |input, budget| {
        let Some(end) = tags::inline_end(input.tail(), budget)? else {
            return Ok(None);
        };

        Ok(Some(InlineMatch::leaf(
            input.position + end,
            AnyPayload::new(markdown_commonmark_contracts::HtmlInline {
                literal: input.tail()[..end].into(),
            }),
        )))
    })
    .identified_by(rules::HTML_INLINE)
}

pub fn plugin() -> &'static SyntaxPlugin {
    static PLUGIN: LazyLock<SyntaxPlugin> = LazyLock::new(|| {
        let mut plugin = SyntaxPlugin::new(&markdown_commonmark_contracts::declarations().html);
        plugin.add(block_rule());
        plugin.add(inline_rule());
        plugin
    });

    &PLUGIN
}
