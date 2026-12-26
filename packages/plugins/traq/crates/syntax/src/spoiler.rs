use markdown_parser::AnyPayload;
use markdown_parser::grammar::RuleId;
use markdown_parser::grammar::SyntaxPlugin;
use markdown_parser::rules::inline::InlineRule;
use markdown_syntax::delimiters::paired_rule;
pub use markdown_traq_contracts::{Spoiler, SpoilerDelimiter};
use std::num::NonZeroUsize;
use std::sync::OnceLock;

const DEFAULT: SpoilerDelimiter = SpoilerDelimiter::Bang;

struct Syntax {
    plugin: SyntaxPlugin,
    inline_rule: InlineRule,
}

impl Syntax {
    fn new(marker: &'static str) -> Self {
        let bytes = marker.as_bytes();
        let width = NonZeroUsize::new(bytes.len()).expect("nonempty spoiler marker");

        assert!(
            marker.is_ascii() && bytes.iter().all(|&byte| byte == bytes[0]),
            "paired rules require one repeated ASCII character"
        );

        let inline_rule = paired_rule(
            &bytes[..1],
            RuleId::new("traq/spoiler", "spoiler"),
            width,
            || AnyPayload::new(Spoiler {}),
        );

        let plugin = SyntaxPlugin::from_rule(
            &markdown_traq_contracts::declarations().spoiler,
            &inline_rule,
        );

        Self {
            plugin,
            inline_rule,
        }
    }
}

fn syntax(delimiter: SpoilerDelimiter) -> &'static Syntax {
    static BANG: OnceLock<Syntax> = OnceLock::new();
    let cache = match delimiter {
        SpoilerDelimiter::Bang => &BANG,
    };

    cache.get_or_init(|| Syntax::new(delimiter.marker()))
}

pub fn inline_rule() -> &'static InlineRule {
    &syntax(DEFAULT).inline_rule
}

pub fn plugin() -> &'static SyntaxPlugin {
    plugin_for(DEFAULT)
}

pub fn plugin_for(delimiter: SpoilerDelimiter) -> &'static SyntaxPlugin {
    &syntax(delimiter).plugin
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_parser::GrammarBuilder;
    use markdown_parser::rules::SyntaxRule;

    #[test]
    fn default_plugin_and_precedence_anchor_share_the_bang_rule() {
        assert!(plugin().same(plugin_for(SpoilerDelimiter::Bang)));
        assert!(std::ptr::eq(
            inline_rule(),
            &syntax(SpoilerDelimiter::Bang).inline_rule
        ));

        for delimiter in SpoilerDelimiter::ALL {
            let rule = SyntaxRule::from(&syntax(delimiter).inline_rule);
            assert!(plugin_for(delimiter).rules()[0].same(&rule));
        }
    }

    #[test]
    fn each_grammar_recognizes_only_its_selected_delimiter() {
        let commonmark = markdown_commonmark_syntax::Syntax::default();
        let source = "!!bang!! ||pipe||";
        let pipe = Syntax::new("||");

        for (selected, expected) in [(plugin(), "!!bang!!"), (&pipe.plugin, "||pipe||")] {
            let mut builder = GrammarBuilder::new();
            commonmark.register(&mut builder).unwrap();
            builder.add(selected).unwrap();

            let parser = builder.build_parser().unwrap();
            let parsed = parser.parse_inline_with_syntax(source).unwrap();
            let mut spoilers = parsed
                .document()
                .nodes()
                .filter(|node| node.payload::<Spoiler>().is_some());

            let spoiler = spoilers.next().unwrap();
            assert!(spoilers.next().is_none());

            let span = spoiler.span();
            assert_eq!(&source[span.start..span.end], expected);

            let syntax = parsed.syntax_for(spoiler).unwrap();
            assert_eq!(syntax.markers.len(), 2);

            let opening = syntax.markers[0].spans()[0];
            let closing = syntax.markers[1].spans()[0];
            assert_eq!(opening.start..opening.end, span.start..span.start + 2);
            assert_eq!(closing.start..closing.end, span.end - 2..span.end);
        }
    }
}
