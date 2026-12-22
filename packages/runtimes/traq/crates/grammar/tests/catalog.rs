use markdown_parser::{ParsePhase, Parser};
use traq_markdown_features::GrammarProfile;
use traq_markdown_grammar::bindings::GrammarConfiguration;
use traq_markdown_grammar::bindings::{GrammarConfigurationError, PluginSelection, syntax_catalog};
use traq_markdown_grammar::presets;

#[test]
fn bundled_recipes_match_native_presets() {
    let catalog = syntax_catalog();

    for (profile, expected) in [
        (GrammarProfile::Commonmark, presets::commonmark::grammar()),
        (GrammarProfile::TraqV1, presets::traq::v1::grammar()),
    ] {
        let json = serde_json::to_string(profile.recipe()).unwrap();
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
fn named_grammars_share_native_compilations() {
    use traq_markdown_grammar::bindings;

    let expected = [
        ("commonmark", presets::commonmark::grammar()),
        ("traq.v1", presets::traq::v1::grammar()),
    ];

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
fn plugin_order_and_the_choice_of_default_variant_do_not_affect_v1() {
    let mut selection = GrammarProfile::TraqV1.recipe().clone();
    let expected = presets::traq::v1::grammar();
    let catalog = syntax_catalog();

    selection.plugins.reverse();
    for _ in 0..selection.plugins.len() {
        let grammar = selection.compile(catalog).unwrap();
        assert_eq!(grammar.describe(), expected.describe());
        selection.plugins.rotate_left(1);
    }

    for item in &mut selection.plugins {
        item.variant = None;
    }

    let grammar = selection.compile(catalog).unwrap();
    assert_eq!(grammar.describe(), expected.describe());
    assert_eq!(
        Parser::new(&grammar).parse_inline("!!x!! **y**").unwrap(),
        Parser::new(expected).parse_inline("!!x!! **y**").unwrap(),
    );
}

#[test]
fn the_same_selection_works_across_different_registration_ids() {
    use traq_markdown_grammar::bindings::{Catalog, RuleOrder};

    let mut reversed = Catalog::default();

    for feature in traq_markdown_features::all().iter().rev() {
        let syntax = (feature.syntax)();
        let id = reversed.plugin(syntax);

        reversed
            .exports_mut()
            .plugins
            .entry(feature.export.group.into())
            .or_default()
            .insert(feature.export.member.into(), id);

        if feature.id == traq_markdown_features::FeatureId::Spoiler {
            reversed.register_variant(id, "bang", syntax).unwrap();
        }
    }

    let order: RuleOrder = serde_json::from_str(include_str!(
        "../../../../../profiles/traq/recipes/order-v1.json"
    ))
    .unwrap();
    reversed.register_order("traq/v1", order).unwrap();

    let selection = GrammarProfile::TraqV1.recipe();
    assert_ne!(
        reversed.exports().plugins,
        syntax_catalog().exports().plugins
    );
    assert_eq!(
        selection.compile(&reversed).unwrap().describe(),
        selection.compile(syntax_catalog()).unwrap().describe()
    );
}

#[test]
fn invalid_selections_fail_at_their_source() {
    let mut selection = GrammarProfile::TraqV1.recipe().clone();
    let catalog = syntax_catalog();

    for item in [
        PluginSelection {
            plugin: "unknown".into(),
            variant: None,
        },
        PluginSelection {
            plugin: "traq/spoiler".into(),
            variant: Some("pipe".into()),
        },
        selection.plugins[0].clone(),
    ] {
        let position = selection.plugins.len();
        selection.plugins.push(item);
        assert!(matches!(selection.compile(catalog),
            Err(GrammarConfigurationError::Selection { index, .. }) if index == position));
        selection.plugins.pop();
    }

    selection.order = "unknown".into();
    assert!(matches!(
        selection.compile(catalog),
        Err(GrammarConfigurationError::Order(_))
    ));
}
