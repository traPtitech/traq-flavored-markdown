use markdown_commonmark_contracts::{List, Paragraph, Text, ThematicBreak};
use markdown_commonmark_features::{catalog, commonmark, minimal, plugins::commonmark as plugins};
use markdown_grammar::Plugin;
use markdown_parser::Parser;

fn selected(features: &[Plugin<'_>]) -> Parser {
    let mut grammar = minimal("commonmark");

    for &feature in features {
        grammar = grammar.with(feature);
    }

    Parser::new(&grammar.compile(catalog()).unwrap())
}

#[test]
fn core_keeps_markers_as_text_and_splits_paragraphs() {
    let parser = selected(&[]);
    let first = "# title\n---\n> **bold** [a](url) &amp;";
    let document = parser.parse(&format!("{first}\n\n- item")).unwrap();

    assert_eq!(document.children().count(), 2);

    for (node, text) in document.children().zip([first, "- item"]) {
        assert!(node.payload::<Paragraph>().is_some());
        assert_eq!(node.children().count(), 1);
        assert_eq!(
            node.first_child().unwrap().payload::<Text>().unwrap().value,
            text
        );
    }
}

#[test]
fn lists_only_yield_to_an_enabled_thematic_break() {
    let lists = selected(&[plugins::list()]);
    let both = selected(&[plugins::list(), plugins::thematic()]);

    for source in ["- - -", "- first\n- - -"] {
        let document = lists.parse(source).unwrap();
        assert_eq!(document.children().count(), 1);
        assert!(document.first_child().unwrap().payload::<List>().is_some());

        let document = both.parse(source).unwrap();
        assert!(
            document
                .children()
                .last()
                .unwrap()
                .payload::<ThematicBreak>()
                .is_some()
        );
    }
}

#[test]
fn every_feature_can_be_selected_individually_and_restores_its_profile_position() {
    let base = commonmark();
    let original = base
        .builder(catalog())
        .unwrap()
        .resolve()
        .unwrap()
        .describe();

    for feature in base.plugins() {
        if feature == plugins::core() {
            continue;
        }

        let isolated = selected(&[feature]);
        isolated
            .parse("# title\n\n> item\n\n- [link](url)")
            .unwrap();

        let modified = base.without(feature);
        modified.compile(catalog()).unwrap();

        let restored = modified.with(feature);
        assert_eq!(restored, base);
        let builder = restored.builder(catalog()).unwrap();
        assert_eq!(
            builder.resolve().unwrap().describe(),
            original,
            "{}",
            feature.key()
        );
    }
}
