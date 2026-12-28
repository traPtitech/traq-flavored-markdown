use markdown_grammar::{Grammar, GrammarConfigurationError, Plugin};

const CORE: Plugin<'static> = Plugin::new("commonmark/core").unwrap();
const SPOILER: Plugin<'static> = Plugin::new("custom/spoiler").unwrap();
const BANG: Plugin<'static> = SPOILER.with_variant("bang").unwrap();
const PIPE: Plugin<'static> = SPOILER.with_variant("pipe").unwrap();

#[test]
fn construction_merges_repeated_keys_and_prefers_explicit_choices() {
    let expected = Grammar::of("example", [CORE, BANG]).unwrap();

    for plugins in [[BANG, CORE, SPOILER, BANG], [SPOILER, CORE, BANG, CORE]] {
        let grammar = Grammar::of("example", plugins).unwrap();
        assert_eq!(grammar, expected);
        assert!(grammar.plugins().eq([CORE, BANG]));
    }

    for plugins in [[PIPE, CORE, BANG], [BANG, CORE, PIPE]] {
        assert!(matches!(
            Grammar::of("example", plugins),
            Err(GrammarConfigurationError::Selection { index: 2, .. })
        ));
    }

    assert_eq!(Plugin::new(""), None);
    assert_eq!(CORE.with_variant(""), None);
    assert!(Grammar::of("", [CORE]).is_err());
    assert!(expected.with_order("").is_err());
}

#[test]
fn configuration_and_derivations_share_utf16_key_order() {
    let first = Plugin::new("custom/\u{10000}").unwrap();
    let last = Plugin::new("custom/\u{e000}").unwrap();
    let grammar = Grammar::of("example", [last, first]).unwrap();

    assert!(grammar.plugins().eq([first, last]));
    assert_eq!(grammar.without(first).with(first), grammar);
}

#[test]
fn changing_one_branch_preserves_its_source_and_siblings() {
    let base = Grammar::of("example", [BANG]).unwrap();
    let expanded = base.with(CORE).with(SPOILER);
    let replaced = expanded.with(PIPE).with_order("other").unwrap();
    let reset = expanded.without(PIPE).with(SPOILER);

    assert!(base.plugins().eq([BANG]));
    assert!(expanded.plugins().eq([CORE, BANG]));
    assert!(replaced.plugins().eq([CORE, PIPE]));
    assert!(reset.plugins().eq([CORE, SPOILER]));
    assert_eq!(expanded.order(), "example");
    assert_eq!(replaced.order(), "other");
    assert_eq!(expanded.without(CORE), base);
    assert_eq!(base.without(CORE), base);
    assert_eq!(base.with(BANG), base);
}

#[test]
fn construction_owns_borrowed_names_and_exposes_a_read_only_snapshot() {
    let grammar = {
        let key = String::from("custom/spoiler");
        let variant = String::from("bang");
        Grammar::of(
            "example",
            [Plugin::new(&key).unwrap().with_variant(&variant).unwrap()],
        )
        .unwrap()
    };

    let mut request = grammar.configuration().clone();
    request.plugins.clear();
    assert!(grammar.plugins().eq([BANG]));
    assert_eq!(grammar.configuration().plugins.len(), 1);
}
