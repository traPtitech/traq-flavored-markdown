use markdown_parser::AnyPayload;
use markdown_parser::grammar::SyntaxPlugin;
use markdown_parser::rules::inline::{DelimiterPolicy, InlineRule};
use markdown_syntax::delimiters::MarkerRun;
pub use markdown_traq_contracts::{Spoiler, SpoilerDelimiter};
use std::num::NonZeroUsize;
use std::sync::{LazyLock, OnceLock};

const DEFAULT: SpoilerDelimiter = SpoilerDelimiter::Bang;

fn make_plugin(marker: &'static str) -> SyntaxPlugin {
    let bytes = marker.as_bytes();
    let width = NonZeroUsize::new(bytes.len()).expect("nonempty spoiler marker");

    assert!(
        marker.is_ascii() && bytes.iter().all(|&byte| byte == bytes[0]),
        "paired rules require one repeated ASCII character"
    );

    let inline_rule = InlineRule::new(&bytes[..1], move |input, budget| {
        let Some(mut run) = MarkerRun::scan(input, width, budget)? else {
            return Ok(None);
        };

        // An even run can consume the bang that starts an embedded reference.
        let end = run.matched_end();

        if marker == SpoilerDelimiter::Bang.marker()
            && input.source.text().as_bytes().get(end.get()) == Some(&b'{')
            && input.has_rule(crate::rules::JSON_REFERENCE)
            && crate::references::starts_at(input, end - 1, budget)?
        {
            run.reserve_last();
        }

        let policy = DelimiterPolicy::simple(|| AnyPayload::new(Spoiler {}));
        Ok(run.pair(policy))
    })
    .identified_by(crate::rules::SPOILER);

    SyntaxPlugin::from_rule(
        &markdown_traq_contracts::declarations().spoiler,
        inline_rule,
    )
}

pub fn plugin() -> &'static SyntaxPlugin {
    plugin_for(DEFAULT)
}

pub fn plugin_for(delimiter: SpoilerDelimiter) -> &'static SyntaxPlugin {
    static BANG: OnceLock<SyntaxPlugin> = OnceLock::new();
    let cache = match delimiter {
        SpoilerDelimiter::Bang => &BANG,
    };

    cache.get_or_init(|| make_plugin(delimiter.marker()))
}

pub(super) fn variants() -> &'static [(&'static str, &'static SyntaxPlugin)] {
    static VARIANTS: LazyLock<[(&str, &SyntaxPlugin); SpoilerDelimiter::ALL.len()]> =
        LazyLock::new(|| {
            SpoilerDelimiter::ALL.map(|delimiter| (delimiter.variant(), plugin_for(delimiter)))
        });

    VARIANTS.as_slice()
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_parser::GrammarBuilder;

    #[test]
    fn variants_share_the_default_plugin_and_rule_id() {
        assert!(plugin().same(plugin_for(SpoilerDelimiter::Bang)));

        for delimiter in SpoilerDelimiter::ALL {
            let [rule] = plugin_for(delimiter).rules() else {
                panic!("expected a single spoiler rule");
            };

            assert_eq!(rule.key(), Some(crate::rules::SPOILER.key()));
        }
    }

    #[test]
    fn trailing_bang_belongs_to_the_embedding_across_run_lengths() {
        let mut builder = GrammarBuilder::new();
        markdown_commonmark_syntax::Syntax::default()
            .register(&mut builder)
            .unwrap();
        builder.add(plugin()).unwrap();
        builder.add(crate::references::plugin()).unwrap();

        let parser = builder.build_parser().unwrap();
        let literal = r#"!{"type":"file", "id":"00000000-0000-0000-0000-000000000001","raw":"猫"}"#;

        for prefix in ["", "!", "!!", "!!!", "!!!!"] {
            let source = format!("{prefix}{literal}!!");
            let document = parser.parse_inline(&source).unwrap();

            let node = document
                .nodes()
                .find(|node| node.payload::<crate::references::Embedding>().is_some())
                .unwrap();
            let embedding = node.payload::<crate::references::Embedding>().unwrap();

            assert_eq!(node.span().start, prefix.len());
            assert_eq!(embedding.literal, literal);
            assert_eq!(embedding.label, "猫");
        }
    }

    #[test]
    fn standalone_spoilers_treat_reference_json_as_text() {
        let commonmark = markdown_commonmark_syntax::Syntax::default();
        let mut builder = GrammarBuilder::new();
        commonmark.register(&mut builder).unwrap();
        builder.add(plugin()).unwrap();

        let parser = builder.build_parser().unwrap();
        let source =
            r#"!!{"type":"user","raw":"@a","id":"00000000-0000-0000-0000-000000000001"}!!"#;
        let document = parser.parse_inline(source).unwrap();

        assert!(
            document
                .nodes()
                .any(|node| node.payload::<Spoiler>().is_some())
        );
    }

    #[test]
    fn each_grammar_recognizes_only_its_selected_delimiter() {
        let commonmark = markdown_commonmark_syntax::Syntax::default();
        let source = "!!bang!! ||pipe||";
        let pipe = make_plugin("||");

        for (selected, expected) in [(plugin(), "!!bang!!"), (&pipe, "||pipe||")] {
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
