//! Preserve source blank lines left after a block's paragraph separator.
use markdown_parser::grammar::SyntaxPlugin;
use markdown_parser::rules::block::{BlockRule, BlockStart, Following};
use std::sync::LazyLock;

pub use markdown_traq_contracts::BlankLine;

pub fn plugin() -> &'static SyntaxPlugin {
    static PLUGIN: LazyLock<SyntaxPlugin> = LazyLock::new(|| {
        let rule = BlockRule::new(|input, _| {
            if !input.current().bytes().all(|b| b == b' ' || b == b'\t') {
                return Ok(None);
            }

            let mut completed = input.leaf(input.start + 1, BlankLine {}.into())?;
            completed.following = Following::Preserve;

            Ok(Some(BlockStart::Complete(completed)))
        })
        .identified_by(crate::rules::BLANK);

        SyntaxPlugin::from_rule(&markdown_traq_contracts::declarations().spacing, rule)
    });

    &PLUGIN
}
