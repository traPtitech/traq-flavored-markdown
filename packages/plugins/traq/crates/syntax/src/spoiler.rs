use markdown_parser::AnyPayload;
use markdown_parser::grammar::RuleId;
use markdown_parser::grammar::SyntaxPlugin;
use markdown_parser::rules::inline::InlineRule;
use markdown_syntax::delimiters::paired_rule;
pub use markdown_traq_contracts::Spoiler;
use std::num::NonZeroUsize;
use std::sync::LazyLock;

/// The grammar selects one delimiter for both ends of each spoiler.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Delimiter {
    Bang,
    #[cfg(test)]
    Pipe,
}

struct Syntax {
    plugin: SyntaxPlugin,
    inline_rule: InlineRule,
}

impl Syntax {
    fn new(marker: &'static [u8; 1]) -> Self {
        let inline_rule = paired_rule(
            marker,
            RuleId::new("traq/spoiler", "spoiler"),
            const { NonZeroUsize::new(2).unwrap() },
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

impl Delimiter {
    fn syntax(self) -> &'static Syntax {
        static BANG: LazyLock<Syntax> = LazyLock::new(|| Syntax::new(b"!"));
        #[cfg(test)]
        static PIPE: LazyLock<Syntax> = LazyLock::new(|| Syntax::new(b"|"));

        match self {
            Self::Bang => &BANG,
            #[cfg(test)]
            Self::Pipe => &PIPE,
        }
    }

    pub fn inline_rule(self) -> &'static InlineRule {
        &self.syntax().inline_rule
    }

    pub fn plugin(self) -> &'static SyntaxPlugin {
        &self.syntax().plugin
    }
}

pub fn inline_rule() -> &'static InlineRule {
    Delimiter::Bang.inline_rule()
}

pub fn plugin() -> &'static SyntaxPlugin {
    Delimiter::Bang.plugin()
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_parser::GrammarBuilder;
    use markdown_parser::rules::Contribution;

    #[test]
    fn default_plugin_and_precedence_anchor_share_the_bang_rule() {
        assert!(plugin().same(Delimiter::Bang.plugin()));
        assert!(std::ptr::eq(inline_rule(), Delimiter::Bang.inline_rule()));

        for delimiter in [Delimiter::Bang, Delimiter::Pipe] {
            let rule = Contribution::from(delimiter.inline_rule());
            assert!(delimiter.plugin().rules()[0].same(&rule));
        }
    }

    #[test]
    fn each_grammar_recognizes_only_its_selected_delimiter() {
        let commonmark = markdown_commonmark_syntax::Syntax::default();
        let source = "!!bang!! ||pipe||";

        for (delimiter, expected) in [(Delimiter::Bang, "!!bang!!"), (Delimiter::Pipe, "||pipe||")]
        {
            let mut builder = GrammarBuilder::new();
            builder.add(&commonmark.plugin).unwrap();
            builder.add(delimiter.plugin()).unwrap();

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
