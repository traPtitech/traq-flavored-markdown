use markdown_commonmark_contracts::{List, Paragraph, Text, ThematicBreak};
use markdown_commonmark_features::{catalog, recipe};
use markdown_parser::Parser;

fn selected(features: &[&str]) -> Parser {
    let mut selection = recipe().clone();

    selection.plugins.retain(|item| {
        item.plugin == "commonmark/core" || features.contains(&item.plugin.as_str())
    });

    Parser::new(&selection.compile(catalog()).unwrap())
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
    let lists = selected(&["commonmark/list"]);
    let both = selected(&["commonmark/list", "commonmark/thematic"]);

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
    let original = recipe()
        .builder(catalog())
        .unwrap()
        .resolve()
        .unwrap()
        .describe();

    for feature in &recipe().plugins {
        if feature.plugin == "commonmark/core" {
            continue;
        }

        let key = feature.plugin.as_str();
        let isolated = selected(&[key]);
        isolated
            .parse("# title\n\n> item\n\n- [link](url)")
            .unwrap();

        let mut modified = recipe().clone();
        modified.plugins.retain(|item| item.plugin != key);
        modified.compile(catalog()).unwrap();

        modified.plugins.insert(0, feature.clone());
        let restored = modified.builder(catalog()).unwrap();

        assert_eq!(restored.resolve().unwrap().describe(), original, "{key}");
    }
}
