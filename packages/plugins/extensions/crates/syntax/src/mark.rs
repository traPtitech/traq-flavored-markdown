use crate::rules;
pub use markdown_extensions_contracts::Mark;
use markdown_parser::AnyPayload;
use markdown_parser::grammar::SyntaxPlugin;
use markdown_syntax::delimiters::paired_rule;
use std::num::NonZeroUsize;
use std::sync::LazyLock;

pub fn plugin() -> &'static SyntaxPlugin {
    static PLUGIN: LazyLock<SyntaxPlugin> = LazyLock::new(|| {
        let rule = paired_rule(
            b"=",
            rules::MARK,
            const { NonZeroUsize::new(2).unwrap() },
            || AnyPayload::new(Mark {}),
        );

        SyntaxPlugin::from_rule(&markdown_extensions_contracts::declarations().mark, rule)
    });

    &PLUGIN
}
