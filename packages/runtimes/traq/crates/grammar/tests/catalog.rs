use markdown_parser::{ParsePhase, Parser};
use traq_markdown_features::GrammarProfile;
use traq_markdown_grammar::bindings::GrammarConfiguration;
use traq_markdown_grammar::bindings::bundled;
use traq_markdown_grammar::presets;

#[test]
fn bundled_recipes_match_native_presets() {
    let catalog = bundled();

    for (index, (profile, expected)) in [
        (GrammarProfile::Commonmark, presets::commonmark::grammar()),
        (GrammarProfile::TraqV1, presets::traq::v1::grammar()),
    ]
    .into_iter()
    .enumerate()
    {
        assert_eq!(
            catalog.describe().presets[index].description,
            expected.describe()
        );

        let configuration = GrammarConfiguration {
            recipe: profile.recipe().clone(),
            edits: vec![],
        };
        let json = serde_json::to_string(&configuration).unwrap();
        let configuration: GrammarConfiguration = serde_json::from_str(&json).unwrap();
        let grammar = configuration.compile(catalog).unwrap();

        assert_eq!(grammar.describe(), expected.describe());

        for source in [
            "**text** <i>x</i>",
            "$x$ ==x== :stamp:",
            "- item\n\t- child",
            "!{\"type\":\"user\",\"id\":\"u\",\"raw\":\"@u\"}",
        ] {
            assert_eq!(
                Parser::new(&grammar).parse(source).unwrap(),
                Parser::new(expected).parse(source).unwrap()
            );
        }
    }
}

#[test]
fn stored_grammar_names_select_independent_parsers_without_fallback() {
    use traq_markdown_grammar::bindings;

    let commonmark = bindings::parser("commonmark").unwrap();
    let traq = bindings::parser("traq.v1").unwrap();

    for _ in 0..2 {
        let source = "!!secret!!";

        assert_eq!(
            commonmark.parse(source).unwrap(),
            presets::commonmark::parser().parse(source).unwrap()
        );

        assert_eq!(
            traq.parse(source).unwrap(),
            presets::traq::v1::parser().parse(source).unwrap()
        );

        assert_ne!(
            commonmark.parse(source).unwrap(),
            traq.parse(source).unwrap()
        );
    }

    for version in ["", "traq", "traq.v999", "traq.v1.extra"] {
        assert!(bindings::parser(version).is_err());
    }
}

#[test]
fn named_grammars_share_native_compilations_and_sdk_names() {
    use traq_markdown_grammar::bindings;

    assert_eq!(bindings::preset_exports(), bundled().exports().presets);

    assert_eq!(
        serde_json::to_value(bindings::preset_exports()).unwrap(),
        serde_json::json!({"commonmark": 0, "traq": {"v1": 1}})
    );

    let expected = [
        ("commonmark", presets::commonmark::grammar()),
        ("traq.v1", presets::traq::v1::grammar()),
    ];

    assert_eq!(bindings::grammars().len(), expected.len());

    for (name, native) in expected {
        let selected = bindings::grammar(name).unwrap();

        assert_eq!(selected.plugins().len(), native.plugins().len());

        assert!(
            selected
                .plugins()
                .zip(native.plugins())
                .all(|(selected, native)| std::ptr::eq(selected, native)),
            "{name} must reuse the native compilation"
        );
    }
}

#[test]
fn traq_v1_resolves_the_full_rule_order() {
    let grammar = presets::traq::v1::grammar();
    let order = |phase: ParsePhase| {
        grammar
            .rules()
            .filter(|(_, rule)| rule.phase() == phase)
            .map(|(plugin, rule)| {
                let group = plugin.namespace().unwrap().name();
                format!("{group}/{}/{}", plugin.name(), rule.name().unwrap())
            })
            .collect::<Vec<_>>()
    };

    assert_eq!(
        order(ParsePhase::Block),
        [
            "commonmark/core/definition",
            "traq/spacing/blank",
            "commonmark/core/blank",
            "extensions/table/table",
            "extensions/math/math",
            "commonmark/core/fence",
            "commonmark/core/indented",
            "commonmark/core/heading",
            "commonmark/core/thematic",
            "commonmark/core/quote",
            "commonmark/core/list",
            "commonmark/core/paragraph"
        ]
    );

    assert_eq!(
        order(ParsePhase::Inline),
        [
            "commonmark/core/escape",
            "extensions/math/math",
            "commonmark/core/code",
            "traq/spoiler/spoiler",
            "extensions/strikethrough/strikethrough",
            "extensions/mark/mark",
            "commonmark/core/emphasis",
            "traq/references/json_reference",
            "commonmark/core/link",
            "commonmark/core/autolink",
            "traq/stamp/stamp",
            "extensions/linkify/linkify",
            "commonmark/core/entity",
            "commonmark/core/newline"
        ]
    );

    assert_eq!(order(ParsePhase::Text), ["extensions/linkify/linkify"]);
}

#[test]
fn precedence_is_independent_of_the_order_of_constraints() {
    let configuration = |edges: &[(&str, &str)]| -> GrammarConfiguration {
        let before = edges
            .iter()
            .map(|(from, to)| {
                serde_json::json!({
                    "phase":"block",
                    "rule":format!("commonmark/core/{from}"),
                    "anchor":format!("commonmark/core/{to}")
                })
            })
            .collect::<Vec<_>>();

        serde_json::from_value(serde_json::json!({
            "recipe":{"plugins":["commonmark/core"],"before":before},"edits":[]
        }))
        .unwrap()
    };

    let a = ("heading", "quote");
    let b = ("quote", "thematic");
    let first = configuration(&[a, b])
        .compile(bundled())
        .unwrap()
        .describe();
    let second = configuration(&[b, a])
        .compile(bundled())
        .unwrap()
        .describe();

    assert_eq!(first, second);
    assert!(first.find("/heading").unwrap() < first.find("/quote").unwrap());
    assert!(first.find("/quote").unwrap() < first.find("/thematic").unwrap());
    assert!(
        configuration(&[a, ("quote", "heading")])
            .compile(bundled())
            .is_err()
    );
    assert!(
        configuration(&[("quote", "quote")])
            .compile(bundled())
            .is_err()
    );
}
