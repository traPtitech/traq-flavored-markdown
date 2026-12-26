use markdown_commonmark_contracts::{Emphasis, Image, Link, Text};
use markdown_commonmark_features::{catalog, recipe};
use markdown_grammar::GrammarConfiguration;
use markdown_parser::grammar::PluginDeclaration;
use markdown_parser::rules::inline::{InlineAction, InlineMatch, InlineRule};
use markdown_parser::{Parser, SyntaxPlugin};

fn selection(link: bool, image: bool) -> GrammarConfiguration {
    let mut grammar = recipe().clone();

    grammar.plugins.retain(|item| match item.plugin.as_str() {
        "commonmark/link" => link,
        "commonmark/image" => image,
        _ => true,
    });

    grammar
}

#[test]
fn either_feature_enables_exactly_one_shared_reference_parser() {
    for (link, image, expected_links) in [
        (false, false, 0),
        (true, false, 2),
        (false, true, 0),
        (true, true, 1),
    ] {
        let builder = selection(link, image).builder(catalog()).unwrap();
        let rules = builder.resolve().unwrap();
        let shared = rules
            .rules()
            .filter(|(_, rule)| matches!(rule.key(), Some(("commonmark/references", _))));

        assert_eq!(shared.count(), if link || image { 2 } else { 0 });

        let parser = Parser::new(&rules.compile());
        let parsed = parser
            .parse_with_syntax("[a][r] ![b][r]\n\n[r]: /asset")
            .unwrap();

        let doc = parsed.document();
        let paragraph = doc.first_child().unwrap();
        let links = paragraph
            .children()
            .filter_map(|node| node.payload::<Link>());
        let images = paragraph
            .children()
            .filter_map(|node| node.payload::<Image>());

        assert_eq!(links.count(), expected_links);
        assert_eq!(images.count(), usize::from(image));
        assert_eq!(parsed.detached().len(), usize::from(link || image));
        assert_eq!(doc.children().count(), if link || image { 1 } else { 2 });

        if link && !image {
            let separator = paragraph.children().nth(1).unwrap();
            assert_eq!(separator.payload::<Text>().unwrap().value, " !");
        }
    }
}

#[test]
fn image_only_balances_literal_brackets_without_recognizing_inner_links() {
    let parser = Parser::new(&selection(false, true).compile(catalog()).unwrap());
    let label = "a [b [c] d](/inner) e";
    let document = parser.parse_inline(&format!("![{label}](/image)")).unwrap();
    let image = document.first_child().unwrap();
    let child = image.first_child().unwrap();

    assert_eq!(image.payload::<Image>().unwrap().destination, "/image");
    assert_eq!(child.payload::<Text>().unwrap().value, label);
}

#[test]
fn restoring_features_in_reverse_order_preserves_nested_links_and_images() {
    let mut grammar = selection(false, false);

    for item in recipe().plugins.iter().rev() {
        if matches!(item.plugin.as_str(), "commonmark/link" | "commonmark/image") {
            grammar.plugins.push(item.clone());
        }
    }

    let builder = grammar.builder(catalog()).unwrap();
    assert_eq!(
        builder.describe().unwrap(),
        markdown_commonmark_features::builder().describe().unwrap()
    );

    let parser = builder.build_parser().unwrap();

    let document = parser.parse_inline("[![a](/image)](/page)").unwrap();
    let link = document.first_child().unwrap();
    assert_eq!(link.payload::<Link>().unwrap().destination.url, "/page");
    assert!(link.first_child().unwrap().payload::<Image>().is_some());

    let document = parser.parse_inline("![[a](/page)](/image)").unwrap();
    let image = document.first_child().unwrap();
    assert_eq!(image.payload::<Image>().unwrap().destination, "/image");
    assert!(image.first_child().unwrap().payload::<Link>().is_some());
}

#[test]
fn commonmark_leaves_foreign_closing_brackets_to_their_owner() {
    let foreign = InlineRule::new(b"{]", |input, _| {
        let action = if input.tail().starts_with('{') {
            InlineAction::OpenBracket {
                tag: "custom/emphasis",
                inhibit_on_inner: false,
            }
        } else if input
            .bracket
            .is_some_and(|bracket| bracket.tag == "custom/emphasis")
        {
            InlineAction::CloseBracket {
                payload: Emphasis {}.into(),
                inhibit_brackets: false,
                syntax: None,
            }
        } else {
            return Ok(None);
        };

        Ok(Some(InlineMatch {
            end: input.position + 1,
            action,
        }))
    });

    let mut builder = markdown_commonmark_features::builder();
    builder
        .add(&SyntaxPlugin::from_rule(
            &PluginDeclaration::new("custom"),
            foreign,
        ))
        .unwrap();

    let parser = builder.build_parser().unwrap();
    let document = parser.parse_inline("{label](/url)").unwrap();
    let first = document.first_child().unwrap();

    assert!(first.payload::<Emphasis>().is_some());
}
