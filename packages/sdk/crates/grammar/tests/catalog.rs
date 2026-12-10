use markdown_parser::Parser;
use traq_markdown_grammar::bindings::Composition;
use traq_markdown_grammar::bindings::PresetId;
use traq_markdown_grammar::bindings::RuleId;
use traq_markdown_grammar::bindings::bundled;
use traq_markdown_grammar::presets;

#[test]
fn bundled_compositions_preserve_presets_and_validate_untrusted_recipes() {
    let catalog = bundled();

    for (index, expected) in [presets::commonmark::grammar(), presets::traq::v1::grammar()]
        .into_iter()
        .enumerate()
    {
        assert_eq!(
            catalog.describe().presets[index].description,
            expected.describe()
        );

        let recipe = catalog.preset_composition(PresetId(index)).unwrap();

        let recipe: Composition =
            serde_json::from_str(&serde_json::to_string(&recipe).unwrap()).unwrap();

        let grammar = catalog.build(&recipe).unwrap();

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

        let mut incomplete = recipe.clone();
        incomplete.order.pop();

        assert!(catalog.build(&incomplete).is_err());
        let mut duplicate = recipe.clone();
        duplicate.order[1] = duplicate.order[0];

        assert!(catalog.build(&duplicate).is_err());
        let mut unknown = recipe;
        unknown.plugins[0].rules[0] = RuleId(usize::MAX);

        assert!(catalog.build(&unknown).is_err());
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
