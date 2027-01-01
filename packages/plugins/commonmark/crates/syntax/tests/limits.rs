use markdown_commonmark_contracts::{CodeBlock, List, Paragraph, Text};
use markdown_commonmark_syntax::Syntax;
use markdown_parser::grammar::{PluginDeclaration, SyntaxPlugin};
use markdown_parser::rules::block::{BlockRule, BlockStart};
use markdown_parser::{GrammarBuilder, ParseError, ParseLimits, ParseResource, Parser};

fn parser() -> Parser {
    let syntax = Syntax::default();
    let mut builder = GrammarBuilder::new();
    syntax.register(&mut builder).unwrap();
    Parser::new(&builder.build().unwrap())
}

fn assert_work_limit(result: Result<markdown_parser::Document, ParseError>) {
    assert!(matches!(
        result,
        Err(ParseError::ResourceLimit {
            resource: ParseResource::Work,
            ..
        })
    ));
}

#[test]
fn blank_line_lookahead_spends_work_before_accepting_a_continuation() {
    for source in [
        format!("    a\n{}    b\n", "\n".repeat(4_000)),
        // An empty list item looks ahead without parsing the skipped blank
        // lines again, so later parser stages cannot hide uncharged lookahead.
        format!("-\n{}  b\n", "\n".repeat(4_000)),
    ] {
        let work = source.len() + 100;

        assert_work_limit(
            parser()
                .with_limits(ParseLimits {
                    work,
                    ..ParseLimits::default()
                })
                .parse(&source),
        );
    }
}

#[test]
fn rejected_blank_line_lookahead_still_spends_work() {
    // Consume the remaining blank lines in one test rule. Otherwise the work
    // they spend after the rejected lookahead could mask a missing charge.
    let syntax = Syntax::default();

    let drain = BlockRule::new(|input, _| {
        Ok(input
            .current()
            .is_empty()
            .then(|| BlockStart::ignore(input.lines.end())))
    });

    let mut builder = GrammarBuilder::new();
    syntax.register(&mut builder).unwrap();
    let plugin = SyntaxPlugin::from_rule(&PluginDeclaration::new("drain"), &drain);
    builder.add(&plugin).unwrap();
    builder.before(&drain, &syntax.block.blank).unwrap();
    let grammar = builder.build().unwrap();

    for suffix in ["outside\n", ""] {
        let source = format!("    a\n{}{suffix}", "\n".repeat(4_000));

        assert_work_limit(
            Parser::new(&grammar)
                .with_limits(ParseLimits {
                    work: source.len() + 100,
                    ..ParseLimits::default()
                })
                .parse(&source),
        );
    }
}

#[test]
fn large_code_block_blank_run_fits_a_linear_work_budget() {
    let blanks = "\n".repeat(64_000);
    let source = format!("    a\n{blanks}    b\n");

    let document = parser()
        .with_limits(ParseLimits {
            work: source.len() * 8,
            ..ParseLimits::default()
        })
        .parse(&source)
        .unwrap();

    assert_eq!(document.children().count(), 1);
    let code = document
        .children()
        .next()
        .unwrap()
        .payload::<CodeBlock>()
        .unwrap();

    assert_eq!(code.literal, format!("a\n{blanks}b\n"));
}

#[test]
fn large_list_blank_run_keeps_both_paragraphs_with_linear_work() {
    let source = format!("- a\n{}  b\n", "\n".repeat(8_000));

    let document = parser()
        .with_limits(ParseLimits {
            work: source.len() * 16,
            ..ParseLimits::default()
        })
        .parse(&source)
        .unwrap();

    assert_eq!(document.children().count(), 1);
    let list = document.children().next().unwrap();

    assert!(!list.payload::<List>().unwrap().tight);
    let paragraphs = list.children().next().unwrap().children();

    assert_eq!(paragraphs.count(), 2);

    for (paragraph, expected) in paragraphs.zip(["a", "b"]) {
        assert!(paragraph.payload::<Paragraph>().is_some());

        assert_eq!(
            paragraph
                .children()
                .next()
                .unwrap()
                .payload::<Text>()
                .unwrap()
                .value,
            expected
        );
    }
}

fn assert_rejected_continuations_fit_default_budget(prefix: &str) {
    let source = format!("{prefix}# h\nx\n").repeat(1_000);
    let document = parser().parse(&source).unwrap();

    assert_eq!(document.children().count(), 2_000);
}

#[test]
fn rejected_quote_continuations_fit_default_budget() {
    assert_rejected_continuations_fit_default_budget("> ");
}

#[test]
fn rejected_list_continuations_fit_default_budget() {
    assert_rejected_continuations_fit_default_budget("- ");
}

#[test]
fn long_lazy_quote_continuations_do_not_turn_into_setext_headings() {
    let source = format!("> a\n{}===\n", "a\n".repeat(4_000));
    let document = parser().parse(&source).unwrap();
    let paragraph = &document
        .children()
        .next()
        .unwrap()
        .children()
        .next()
        .unwrap();

    assert!(paragraph.payload::<Paragraph>().is_some());

    assert_eq!(
        paragraph
            .children()
            .last()
            .unwrap()
            .payload::<Text>()
            .unwrap()
            .value,
        "==="
    );
}

#[test]
fn a_wildcard_ascii_delimiter_skips_multibyte_characters() {
    let syntax = Syntax::default();
    let wildcard = markdown_syntax::delimiters::paired_rule(
        b"",
        markdown_parser::grammar::RuleId::new("test", "wildcard"),
        std::num::NonZeroUsize::MIN,
        || unreachable!(),
    );

    let mut builder = GrammarBuilder::new();
    syntax.register(&mut builder).unwrap();
    let plugin = SyntaxPlugin::from_rule(&PluginDeclaration::new("wildcard"), wildcard);
    builder.add(&plugin).unwrap();
    let extended = builder.build_parser().unwrap();
    let source = "猫😀";

    assert_eq!(
        extended.parse_inline(source).unwrap(),
        parser().parse_inline(source).unwrap()
    );
}

#[test]
fn repeated_reference_targets_reserve_payload_before_more_tokens_are_emitted() {
    let source = "[a][r] [a][r]\n\n[r]: /x \"title\"\n";
    let mut limits = ParseLimits::default();
    limits.document.payload_bytes = 13;
    limits.tokens = 8;

    let result = parser().with_limits(limits).parse(source);
    assert!(
        matches!(
            result,
            Err(ParseError::ResourceLimit {
                resource: ParseResource::PayloadBytes,
                ..
            })
        ),
        "{result:?}"
    );

    let document = parser().parse(source).unwrap();
    let mut limits = ParseLimits::default();
    limits.document.payload_bytes = document.stats().payload_bytes;
    assert_eq!(
        parser().with_limits(limits).parse(source).unwrap(),
        document
    );
}

#[test]
fn overlapping_shortcut_labels_charge_each_lookup() {
    let nested = format!("{}{}{}", "[".repeat(40), "x".repeat(4_000), "]".repeat(40));
    let parser = parser().with_limits(ParseLimits {
        work: nested.len() * 20,
        ..ParseLimits::default()
    });

    parser.parse(&nested).unwrap();
    let source = format!("[r]: /path\n\n{nested}");
    assert_work_limit(parser.parse(&source));
}
