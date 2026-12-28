use markdown_parser::{ParsePhase, Parser};
use traq_markdown_features::GrammarProfile;
use traq_markdown_grammar::bindings::GrammarConfiguration;
use traq_markdown_grammar::bindings::{GrammarConfigurationError, PluginSelection, syntax_catalog};
use traq_markdown_grammar::presets;

#[test]
fn bundled_recipes_match_native_presets() {
    let catalog = syntax_catalog();

    for (profile, preset, native) in [
        (
            GrammarProfile::Commonmark,
            presets::commonmark::builder(),
            presets::commonmark::parser(),
        ),
        (
            GrammarProfile::TraqV1,
            presets::traq::v1::builder(),
            presets::traq::v1::parser(),
        ),
    ] {
        let json = serde_json::to_string(profile.selection().configuration()).unwrap();
        let configuration: GrammarConfiguration = serde_json::from_str(&json).unwrap();
        let builder = configuration.builder(catalog).unwrap();

        assert_eq!(builder.describe().unwrap(), preset.describe().unwrap());

        let parser = Parser::new(&configuration.compile(catalog).unwrap());

        for source in [
            "**text** <i>x</i>",
            "$x$ ==x== :stamp:",
            "- item\n\t- child",
            "!{\"type\":\"user\",\"id\":\"u\",\"raw\":\"@u\"}",
        ] {
            assert_eq!(parser.parse(source).unwrap(), native.parse(source).unwrap());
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

    for version in ["", "traq", "traq/v1", "traq.v999", "traq.v1.extra"] {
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

        assert_eq!(
            &selected, native,
            "{name} must reuse the native compilation"
        );
    }
}

#[test]
fn traq_v1_resolves_the_full_rule_order() {
    let builder = presets::traq::v1::builder();
    let resolved = builder.resolve().unwrap();

    let order = |phase: ParsePhase| {
        resolved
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
            "commonmark/references/definition",
            "traq/spacing/blank",
            "commonmark/core/blank",
            "extensions/table/table",
            "extensions/math/math",
            "commonmark/fence/fence",
            "commonmark/indented/indented",
            "commonmark/heading/heading",
            "commonmark/thematic/thematic",
            "commonmark/quote/quote",
            "commonmark/list/list",
            "commonmark/core/paragraph"
        ]
    );

    assert_eq!(
        order(ParsePhase::Inline),
        [
            "commonmark/escape/escape",
            "extensions/math/math",
            "commonmark/code/code",
            "traq/spoiler/spoiler",
            "extensions/strikethrough/strikethrough",
            "extensions/mark/mark",
            "commonmark/emphasis/emphasis",
            "traq/references/json_reference",
            "commonmark/link/link",
            "commonmark/image/image",
            "commonmark/references/close",
            "commonmark/autolink/autolink",
            "traq/stamp/stamp",
            "extensions/linkify/linkify",
            "commonmark/entity/entity",
            "commonmark/newline/newline"
        ]
    );

    assert_eq!(order(ParsePhase::Text), ["extensions/linkify/linkify"]);
}

#[test]
fn plugin_order_and_the_choice_of_default_variant_do_not_affect_v1() {
    let mut selection = GrammarProfile::TraqV1.selection().configuration().clone();
    let catalog = syntax_catalog();
    let source = "!!x!! **y**";
    let expected_rules = presets::traq::v1::builder().describe().unwrap();
    let expected_document = presets::traq::v1::parser().parse_inline(source).unwrap();

    let check = |configuration: &GrammarConfiguration| {
        let builder = configuration.builder(catalog).unwrap();
        let resolved = builder.resolve().unwrap();
        assert_eq!(resolved.describe(), expected_rules);

        let parser = Parser::new(&resolved.compile());
        assert_eq!(parser.parse_inline(source).unwrap(), expected_document);
    };

    selection.plugins.reverse();

    for _ in 0..selection.plugins.len() {
        check(&selection);
        selection.plugins.rotate_left(1);
    }

    for item in &mut selection.plugins {
        item.variant = None;
    }

    check(&selection);
}

#[test]
fn the_same_selection_works_across_different_registration_ids() {
    use traq_markdown_grammar::bindings::CatalogBuilder;

    let mut builder = CatalogBuilder::new();

    for feature in traq_markdown_features::commonmark_syntax().features().rev() {
        builder
            .export_plugin("commonmark", feature.name(), feature)
            .unwrap();
    }

    for feature in traq_markdown_features::all().iter().rev() {
        let syntax = (feature.syntax)();
        let mut registration = builder
            .export_plugin(feature.export.group, feature.export.member, syntax)
            .unwrap();

        if feature.id == traq_markdown_features::FeatureId::Spoiler {
            registration.variant("bang", syntax).unwrap();
        }
    }

    builder
        .register_order("traq/v1", GrammarProfile::TraqV1.rule_order().unwrap())
        .unwrap();

    let reversed = builder.build().unwrap();
    let selection = GrammarProfile::TraqV1.selection();
    assert_ne!(
        reversed.exports().plugins,
        syntax_catalog().exports().plugins
    );

    let reordered = selection.builder(&reversed).unwrap();
    let original = selection.builder(syntax_catalog()).unwrap();
    assert_eq!(reordered.describe().unwrap(), original.describe().unwrap());

    let source = "!!secret!! ==mark== :stamp:";
    assert_eq!(
        reordered.build_parser().unwrap().parse(source).unwrap(),
        original.build_parser().unwrap().parse(source).unwrap()
    );
}

#[test]
fn invalid_selections_fail_at_their_source() {
    let mut selection = GrammarProfile::TraqV1.selection().configuration().clone();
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
