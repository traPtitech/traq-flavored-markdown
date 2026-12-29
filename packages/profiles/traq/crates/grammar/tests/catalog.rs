use markdown_grammar::{GrammarConfiguration, PluginSelection};
use markdown_parser::{ParsePhase, Parser};
use traq_markdown_grammar::{GrammarConfigurationError, Preset, syntax_catalog};

#[test]
fn bundled_recipes_match_native_presets() {
    let catalog = syntax_catalog();

    for profile in Preset::ALL {
        let native = profile.parser();
        let json = serde_json::to_string(profile.selection().configuration()).unwrap();
        let configuration: GrammarConfiguration = serde_json::from_str(&json).unwrap();
        let builder = configuration.builder(catalog).unwrap();

        assert_eq!(
            builder.describe().unwrap(),
            profile.builder().describe().unwrap()
        );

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
    let commonmark = "commonmark".parse::<Preset>().unwrap().parser();
    let traq = "traq.v1".parse::<Preset>().unwrap().parser();

    for _ in 0..2 {
        let source = "!!secret!!";

        assert_eq!(
            commonmark.parse(source).unwrap(),
            Preset::CommonMark.parser().parse(source).unwrap()
        );

        assert_eq!(
            traq.parse(source).unwrap(),
            Preset::TraqV1.parser().parse(source).unwrap()
        );

        assert_ne!(
            commonmark.parse(source).unwrap(),
            traq.parse(source).unwrap()
        );
    }

    for version in ["", "traq", "traq/v1", "traq.v999", "traq.v1.extra"] {
        assert!(version.parse::<Preset>().is_err());
    }
}

#[test]
fn named_grammars_share_native_compilations() {
    let expected = [
        ("commonmark", Preset::CommonMark.grammar()),
        ("traq.v1", Preset::TraqV1.grammar()),
    ];

    for (name, native) in expected {
        let selected = name.parse::<Preset>().unwrap().grammar();

        assert!(
            std::ptr::eq(selected, native),
            "{name} must reuse the native compilation"
        );
    }
}

#[test]
fn traq_v1_resolves_the_full_rule_order() {
    let builder = Preset::TraqV1.builder();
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
    let mut selection = Preset::TraqV1.selection().configuration().clone();
    let catalog = syntax_catalog();
    let source = "!!x!! **y**";
    let expected_rules = Preset::TraqV1.builder().describe().unwrap();
    let expected_document = Preset::TraqV1.parser().parse_inline(source).unwrap();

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
fn invalid_selections_fail_at_their_source() {
    let mut selection = Preset::TraqV1.selection().configuration().clone();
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
