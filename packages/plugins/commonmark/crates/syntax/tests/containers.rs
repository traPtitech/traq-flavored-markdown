#[path = "../../../../../../tests/support/commonmark_html.rs"]
mod html;

use markdown_commonmark_contracts::{CodeBlock, List, Paragraph};
use markdown_commonmark_syntax::Syntax;
use markdown_parser::{GrammarBuilder, Parser};

fn parser() -> Parser {
    let syntax = Syntax::default();
    let mut builder = GrammarBuilder::new();
    syntax.register(&mut builder).unwrap();
    Parser::new(&builder.build().unwrap())
}

#[test]
fn a_missing_container_prefix_does_not_rerun_child_start_rules() {
    use markdown_parser::grammar::{PluginDeclaration, SyntaxPlugin};
    use markdown_parser::rules::block::BlockRule;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    let syntax = Syntax::default();
    let starts = Arc::new(AtomicUsize::new(0));
    let observed = Arc::clone(&starts);
    let observer = BlockRule::new(move |input, _| {
        // Only count the innermost child, after all prefixes have been stripped.
        if matches!(input.current(), "para" | "# heading" | "~~~") {
            assert!(input.is_first_line());
            observed.fetch_add(1, Ordering::Relaxed);
        }

        Ok(None)
    });

    let mut builder = GrammarBuilder::new();
    syntax.register(&mut builder).unwrap();
    let plugin = SyntaxPlugin::from_rule(&PluginDeclaration::new("observer"), &observer);
    builder.add(&plugin).unwrap();
    builder.before(&observer, &syntax.block.definition).unwrap();
    let parser = builder.build_parser().unwrap();

    let document = parser.parse("> # heading\noutside\n> # heading").unwrap();
    assert_eq!(document.children().count(), 3);
    assert_eq!(starts.swap(0, Ordering::Relaxed), 2);

    for prefix in ["> ", "- ", "> - ", "- > ", "> > - "] {
        for (child, blocks) in [("para", 1), ("# heading", 2), ("~~~", 2)] {
            let source = format!("{prefix}{child}\nafter");
            let document = parser.parse(&source).unwrap();
            assert_eq!(document.children().count(), blocks, "{source:?}");
            assert_eq!(starts.swap(0, Ordering::Relaxed), 1, "{source:?}");

            let parsed = parser.parse_with_syntax(&source).unwrap();
            assert_eq!(parsed.document(), &document, "{source:?}");
            assert_eq!(
                starts.swap(0, Ordering::Relaxed),
                1,
                "{source:?} with syntax"
            );
        }
    }
}

#[test]
fn lazy_continuation_requires_an_open_paragraph_in_the_innermost_container() {
    let parser = parser();

    for prefix in [
        "> ~~~\n> code\n",
        ">     indented\n>     code\n",
        "> title\n> ===\n",
        "> [link]: /url\n",
        "> para\nlazy\n> # heading\n",
        "- para\nlazy\n  ===\n",
        "- a\n  # heading\n",
        "- a\n  ~~~\n  code\n",
        "> - a\n>   # heading\n",
        "> 123. para\nlazy\n>      # heading\n",
        "- > ~~~\n  > code\n",
    ] {
        let source = format!("{prefix}@alice");
        let parsed = parser.parse_with_syntax(&source).unwrap();
        let document = parsed.document();
        assert_eq!(document, &parser.parse(&source).unwrap());
        let mut blocks = document.children();
        let container = blocks.next().unwrap();
        assert_eq!(container.span().end, prefix.len(), "{source:?}");
        let outside = blocks.next().unwrap();
        assert!(outside.payload::<Paragraph>().is_some(), "{source:?}");
        assert_eq!(outside.span().start, prefix.len());
        assert!(blocks.next().is_none());
    }

    for source in [
        "- # heading\n  para\nafter",
        "- a\n\n  para\nafter",
        "> - # heading\n>   para\nafter",
        "- > # heading\n  > para\nafter",
        "- para\n===\nafter",
    ] {
        let document = parser.parse(source).unwrap();
        assert_eq!(document.children().count(), 1, "{source:?}");
        let last = document
            .nodes()
            .filter(|n| n.payload::<Paragraph>().is_some())
            .last()
            .unwrap();
        assert_eq!(last.span().end, source.len(), "{source:?}");
    }
}

#[test]
fn rejected_inherited_continuation_keeps_indentation_outside_the_container() {
    let parser = parser();

    for prefix in ["> - # heading\n", "> - ~~~\n>   code\n"] {
        let source = format!("{prefix}    outside");
        let parsed = parser.parse_with_syntax(&source).unwrap();
        let mut blocks = parsed.document().children();
        let quote = blocks.next().unwrap();
        let item = quote.first_child().unwrap().first_child().unwrap();
        assert_eq!(quote.span().end, prefix.len());
        assert_eq!(item.span().end, prefix.len());
        assert_eq!(item.first_child().unwrap().span().end, prefix.len());
        assert_eq!(blocks.next().unwrap().span().start, prefix.len());
    }
}

#[test]
fn list_spacing_depends_on_the_next_accepted_child() {
    let parser = parser();

    for (tail, tight) in [
        ("    outside", true),
        ("outside", true),
        (">     inside", false),
    ] {
        let source = format!("> - a\n>\n{tail}");
        let parsed = parser.parse_with_syntax(&source).unwrap();
        let quote = parsed.document().first_child().unwrap();
        let list = quote.children().next().unwrap().payload::<List>().unwrap();

        assert_eq!(list.tight, tight, "{source:?}");
    }
}

#[test]
fn alternating_lazy_lines_fit_a_linear_work_budget() {
    let source = "> para\nlazy\n".repeat(1_000);
    let document = parser()
        .with_limits(markdown_parser::ParseLimits {
            work: source.len() * 32,
            ..Default::default()
        })
        .parse(&source)
        .unwrap();

    assert_eq!(document.children().count(), 1);
    assert_eq!(document.first_child().unwrap().children().count(), 1);
}

#[test]
fn lazy_quote_continuations_cannot_start_nested_lists() {
    let parser = parser();

    for source in [
        "> - parent\n    - child",
        "> - parent\n\t- child",
        "> - parent\r\n    - child",
        "> - parent\n    - child\n    - another",
    ] {
        let document = parser.parse(source).unwrap();

        let continuation = if source.ends_with("another") {
            "- child\n- another"
        } else {
            "- child"
        };

        assert_eq!(
            html::render(document.children()),
            format!("<blockquote>\n<ul>\n<li>parent\n{continuation}</li>\n</ul>\n</blockquote>\n"),
            "{source:?}"
        );
    }
}

#[test]
fn quoted_list_prefixes_and_inherited_lazy_lines_stay_distinct() {
    let parser = parser();

    for (source, expected) in [
        (
            "> - parent\n>   - child",
            "<blockquote>\n<ul>\n<li>parent\n<ul>\n<li>child</li>\n</ul>\n</li>\n</ul>\n</blockquote>\n",
        ),
        (
            "> > - parent\n      - child",
            "<blockquote>\n<blockquote>\n<ul>\n<li>parent\n- child</li>\n</ul>\n</blockquote>\n</blockquote>\n",
        ),
        (
            "> - parent\n    1. child",
            "<blockquote>\n<ul>\n<li>parent\n1. child</li>\n</ul>\n</blockquote>\n",
        ),
    ] {
        assert_eq!(
            html::render(parser.parse(source).unwrap().children()),
            expected,
            "{source:?}"
        );
    }
}

#[test]
fn unquoted_ordered_lists_end_quotes_at_any_start_number() {
    let parser = parser();

    for marker in ["0.", "7.", "7)", "123456789."] {
        let source = format!("> quote\n{marker} item\nnext");
        let start = marker[..marker.len() - 1].parse::<u32>().unwrap();

        assert_eq!(
            html::render(parser.parse(&source).unwrap().children()),
            format!(
                "<blockquote>\n<p>quote</p>\n</blockquote>\n<ol start=\"{start}\">\n<li>item\nnext</li>\n</ol>\n"
            ),
            "{source:?}"
        );
    }

    for source in ["paragraph\n7. item", "> paragraph\n> 7. item"] {
        let html = html::render(parser.parse(source).unwrap().children());

        assert!(!html.contains("<ol"), "{source:?}: {html}");
    }
}

#[test]
fn code_between_paragraphs_does_not_loosen_a_list_without_blank_lines() {
    let parser = parser();

    for separator in ["", "\n"] {
        let source = format!("- example\n  ```\n  code\n  ```\n{separator}  explanation");
        let document = parser.parse(&source).unwrap();
        let list = document.children().next().unwrap();

        assert_eq!(list.payload::<List>().unwrap().tight, separator.is_empty());
        let children = list
            .children()
            .next()
            .unwrap()
            .children()
            .collect::<Vec<_>>();

        assert_eq!(children.len(), 3);
        assert!(children[0].payload::<Paragraph>().is_some());
        assert!(children[1].payload::<CodeBlock>().is_some());
        assert!(children[2].payload::<Paragraph>().is_some());
    }

    let source = "1. parent\n   - first\n   - example\n     ```\n     code\n     ```\n     explanation\n\n2. next";
    let document = parser.parse(source).unwrap();
    let outer = document.children().next().unwrap();

    assert!(!outer.payload::<List>().unwrap().tight);
    let inner = &outer.children().next().unwrap().children().nth(1).unwrap();

    assert!(inner.payload::<List>().unwrap().tight);

    let document = parser
        .parse("- parent\n  - child\n\n  explanation")
        .unwrap();

    assert!(
        !document
            .children()
            .next()
            .unwrap()
            .payload::<List>()
            .unwrap()
            .tight
    );
}

#[test]
fn reordered_rules_leave_zero_length_matches_for_the_next_candidate() {
    let syntax = Syntax::default();
    let mut builder = GrammarBuilder::new();
    syntax.register(&mut builder).unwrap();
    builder
        .before(&syntax.block.list, &syntax.block.thematic)
        .unwrap();
    builder
        .before(&syntax.block.indented, &syntax.block.blank)
        .unwrap();
    let reordered = builder.build_parser().unwrap();
    let standard = parser();

    for source in [
        "- - -",
        "paragraph\n\n- - -",
        "> - - -\n",
        "    \nx",
        "x\n    \ny",
        ">     \n> x",
        "next parse",
    ] {
        assert_eq!(
            reordered.parse_with_syntax(source).unwrap(),
            standard.parse_with_syntax(source).unwrap(),
            "{source:?}"
        );
    }
}

#[test]
fn quote_continuations_accept_up_to_three_columns_before_the_marker() {
    use markdown_parser::syntax::SyntaxMarker;

    let parser = parser();
    let parsed = parser.parse_with_syntax(">     foo\n   > bar\n").unwrap();
    let quote = parsed.document().first_child().unwrap();
    let syntax = parsed.syntax_for(quote).unwrap();

    assert_eq!(
        html::render(parsed.document().children()),
        "<blockquote>\n<pre><code>foo\n</code></pre>\n<p>bar</p>\n</blockquote>\n"
    );

    assert!(matches!(
        &syntax.markers[1],
        SyntaxMarker::Prefix { columns: 5, text, .. } if text == "   > "
    ));
}

#[test]
fn four_columns_leave_the_greater_than_sign_in_the_content() {
    let parser = parser();

    for (first, expected) in [
        (
            ">     foo",
            "<blockquote>\n<pre><code>foo\n</code></pre>\n</blockquote>\n<pre><code>&gt; bar\n</code></pre>\n",
        ),
        (
            "> # foo",
            "<blockquote>\n<h1>foo</h1>\n</blockquote>\n<pre><code>&gt; bar\n</code></pre>\n",
        ),
        (
            "> foo",
            "<blockquote>\n<p>foo\n&gt; bar</p>\n</blockquote>\n",
        ),
        (
            "> - foo",
            "<blockquote>\n<ul>\n<li>foo\n&gt; bar</li>\n</ul>\n</blockquote>\n",
        ),
    ] {
        for indent in ["    ", "\t"] {
            let source = format!("{first}\n{indent}> bar\n");
            let parsed = parser.parse_with_syntax(&source).unwrap();
            let quote = parsed.document().first_child().unwrap();
            let syntax = parsed.syntax_for(quote).unwrap();

            assert_eq!(
                html::render(parsed.document().children()),
                expected,
                "{source:?}"
            );
            assert_eq!(syntax.markers.len(), 1, "{source:?}");
        }
    }
}

#[test]
fn list_delimiters_group_siblings_independently_of_their_numbers() {
    use markdown_commonmark_contracts::{ListKind, OrderedDelimiter};

    let parser = parser();
    let source = "2. two\n999999999. last\n3) three\n- dash\n+ plus\n* star";
    let parsed = parser.parse_with_syntax(source).unwrap();
    let document = parsed.document();

    assert_eq!(document, &parser.parse(source).unwrap());
    let lists: Vec<_> = document.children().collect();
    assert_eq!(lists.len(), 5);

    for (index, start, delimiter, count) in [
        (0, 2, OrderedDelimiter::Period, 2),
        (1, 3, OrderedDelimiter::Parenthesis, 1),
    ] {
        let list = lists[index].payload::<List>().unwrap();
        assert_eq!(
            list.kind,
            ListKind::Ordered {
                start: start.try_into().unwrap(),
                delimiter
            }
        );

        assert_eq!(lists[index].children().count(), count);
    }

    for source in ["1000000000. too long", "paragraph\n2. continuation"] {
        let document = parser.parse(source).unwrap();
        assert_eq!(document.children().count(), 1);
        assert!(
            document
                .first_child()
                .unwrap()
                .payload::<Paragraph>()
                .is_some()
        );
    }
}

#[test]
fn blank_lines_in_fenced_list_items_keep_spaces_beyond_the_prefix() {
    let parser = parser();

    for (prefix, indent) in [("- ", "  "), ("10. ", "    ")] {
        let source = format!("{prefix}~~~\n{indent}x\n{indent}   \n\n{indent}y\n{indent}~~~\n");
        let parsed = parser.parse_with_syntax(&source).unwrap();
        assert_eq!(parsed.document(), &parser.parse(&source).unwrap());

        let code = parsed
            .document()
            .nodes()
            .find_map(|node| node.payload::<CodeBlock>())
            .unwrap();
        assert_eq!(code.literal, "x\n   \n\ny\n");
    }
}
