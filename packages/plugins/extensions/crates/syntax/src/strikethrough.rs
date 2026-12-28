pub use markdown_extensions_contracts::Strikethrough;
use markdown_parser::AnyPayload;
use markdown_parser::grammar::RuleId;
use markdown_parser::grammar::SyntaxPlugin;
use markdown_parser::rules::inline::InlineRule;
use markdown_syntax::delimiters::paired_rule;
use std::num::NonZeroUsize;

pub fn inline_rule() -> &'static InlineRule {
    static RULE: std::sync::LazyLock<InlineRule> = std::sync::LazyLock::new(|| {
        paired_rule(
            b"~",
            RuleId::new("extensions/strikethrough", "strikethrough"),
            const { NonZeroUsize::new(2).unwrap() },
            || AnyPayload::new(Strikethrough {}),
        )
    });

    &RULE
}

pub fn plugin() -> &'static SyntaxPlugin {
    static PLUGIN: std::sync::LazyLock<SyntaxPlugin> = std::sync::LazyLock::new(|| {
        SyntaxPlugin::from_rule(
            &markdown_extensions_contracts::declarations().strikethrough,
            inline_rule(),
        )
    });

    &PLUGIN
}
