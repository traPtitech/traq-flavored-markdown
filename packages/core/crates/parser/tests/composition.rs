use markdown_definitions::PluginDeclaration as Declaration;
use markdown_parser::BuildError;
use markdown_parser::GrammarBuilder;
use markdown_parser::NodeData;
use markdown_parser::NodeRole;
use markdown_parser::ParsePhase;
use markdown_parser::Parser;
use markdown_parser::SyntaxPlugin;
use markdown_parser::grammar::{Block, Inline, RuleId, Text as TextPhase};
use markdown_parser::rules::block::{BlockRule, BlockStart};
use markdown_parser::rules::inline::{InlineMatch, InlineRule, TextRule};

#[derive(Debug, Clone, PartialEq)]
struct Text(String);

impl NodeData for Text {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Inline) }
    }

    fn payload_bytes(&self) -> usize {
        self.0.len()
    }
}

fn text_plugin() -> SyntaxPlugin {
    let mut plugin = SyntaxPlugin::new(&Declaration::new("text"));
    plugin.text(Text);
    plugin
}

fn line_fallback() -> BlockRule {
    BlockRule::fallback(|input, _| {
        input
            .leaf(input.start + 1, Text(input.current().into()).into())
            .map(BlockStart::Complete)
    })
}

fn plugin() -> SyntaxPlugin {
    let mut plugin = text_plugin();
    plugin.add(line_fallback());
    plugin
}

#[test]
fn resolving_and_compiling_rules_does_not_invoke_the_text_provider() {
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    let calls = Arc::new(AtomicUsize::new(0));
    let count = calls.clone();
    let mut plugin = SyntaxPlugin::new(&Declaration::new("text"));

    plugin.text(move |value| {
        count.fetch_add(1, Ordering::Relaxed);
        Text(value)
    });
    plugin.add(line_fallback());

    let mut builder = GrammarBuilder::new();
    builder.add(&plugin).unwrap();
    let rules = builder.resolve().unwrap().compile();
    assert_eq!(calls.load(Ordering::Relaxed), 0);

    let doc = Parser::new(&rules).parse_inline("hello").unwrap();
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(
        doc.first_child().unwrap().payload::<Text>(),
        Some(&Text("hello".into()))
    );
}

#[test]
fn a_text_provider_and_ordinary_rules_need_a_fallback_for_document_parsing() {
    let mut builder = GrammarBuilder::new();
    builder.add(&text_plugin()).unwrap();

    let missing = BuildError::Missing {
        element: "block fallback".into(),
    };
    assert_eq!(builder.build().unwrap_err(), missing);

    let mut blocks = SyntaxPlugin::new(&Declaration::new("ordinary"));
    blocks.add(BlockRule::new(|_, _| Ok(None)));
    builder.add(&blocks).unwrap();
    assert!(matches!(builder.resolve(), Err(error) if error == missing));

    let mut fallback = SyntaxPlugin::new(&Declaration::new("lines"));
    fallback.add(line_fallback());
    let registration = builder.add(&fallback).unwrap();
    let resolved = builder.resolve().unwrap();
    let original = resolved.describe();
    let parser = Parser::new(&resolved.compile());

    for document in [
        parser.parse("abc").unwrap(),
        parser.parse_inline("abc").unwrap(),
    ] {
        assert_eq!(
            document.first_child().unwrap().payload::<Text>(),
            Some(&Text("abc".into()))
        );
    }

    builder.remove(&registration).unwrap();
    assert_eq!(builder.build().unwrap_err(), missing);
    builder.add(&fallback).unwrap();
    assert_eq!(builder.resolve().unwrap().describe(), original);
}

#[test]
fn a_grammar_with_a_fallback_requires_exactly_one_text_provider() {
    let mut fallback = SyntaxPlugin::new(&Declaration::new("lines"));
    fallback.add(line_fallback());

    let mut builder = GrammarBuilder::new();
    builder.add(&fallback).unwrap();
    assert_eq!(
        builder.build().unwrap_err(),
        BuildError::Missing {
            element: "text provider".into()
        }
    );

    builder.add(&text_plugin()).unwrap();
    let mut duplicate = SyntaxPlugin::new(&Declaration::new("duplicate"));
    duplicate.text(Text);
    builder.add(&duplicate).unwrap();
    assert_eq!(
        builder.build().unwrap_err(),
        BuildError::Duplicate {
            element: "text provider".into()
        }
    );
}

#[test]
fn block_fallback_is_unique_and_cannot_precede_an_ordinary_rule() {
    let mut syntax = text_plugin();
    let fallback = line_fallback();
    let ordinary = BlockRule::new(|_, _| Ok(None));
    syntax.add(&fallback);
    syntax.add(&ordinary);

    let mut builder = GrammarBuilder::new();
    builder.add(&syntax).unwrap();
    builder.before(&fallback, &ordinary).unwrap();
    assert!(matches!(
        builder.build(),
        Err(BuildError::PrecedenceCycle { .. })
    ));

    syntax.add(line_fallback());
    let mut builder = GrammarBuilder::new();
    builder.add(&syntax).unwrap();
    assert!(matches!(
        builder.reorder(syntax.rules()),
        Err(BuildError::Duplicate { .. })
    ));
    assert_eq!(
        builder.build().unwrap_err(),
        BuildError::Duplicate {
            element: "block fallback".into()
        }
    );
}

#[test]
fn precedence_errors_show_the_cycle_without_unrelated_predecessors() {
    let leading = InlineRule::new(b"x", |_, _| Ok(None)).named("leading");
    let a = InlineRule::new(b"x", |_, _| Ok(None)).identified_by(RuleId::new("ext/a", "parse"));
    let b = InlineRule::new(b"x", |_, _| Ok(None)).named("local");
    let c = InlineRule::new(b"x", |_, _| Ok(None))
        .identified_by(RuleId::new("ext/c", "parse"))
        .named("different label");

    let mut builder = GrammarBuilder::new();
    builder.add(&plugin()).unwrap();
    let mut extension = SyntaxPlugin::new(&Declaration::new("extra"));
    extension.add(&leading).add(&a).add(&b).add(&c);
    builder.add(&extension).unwrap();

    builder.before(&leading, &a).unwrap();
    builder.before(&a, &b).unwrap();
    builder.before(&b, &c).unwrap();
    builder.before(&c, &a).unwrap();

    let error = builder.build().unwrap_err();

    assert_eq!(error.code(), "cyclic_precedence");
    assert_eq!(
        error.to_string(),
        "cyclic inline rule precedence: ext/a/parse -> extra/local -> ext/c/parse -> ext/a/parse"
    );
}

#[test]
fn rejecting_an_exact_order_preserves_the_registered_rules_and_constraints() {
    let mut syntax = text_plugin();
    let first = BlockRule::new(|_, _| Ok(None)).named("first");
    let second = BlockRule::new(|_, _| Ok(None)).named("second");
    let fallback = line_fallback().named("paragraph");
    let inline = InlineRule::new(b"x", |_, _| Ok(None)).named("inline");
    syntax.add(&first).add(&second).add(&inline).add(&fallback);

    let mut builder = GrammarBuilder::new();
    let handle = builder.add(&syntax).unwrap();
    builder.before(&second, &first).unwrap();
    let snapshot = builder.clone();
    let original = snapshot.resolve().unwrap();

    let invalid = [
        (&first).into(),
        (&fallback).into(),
        (&inline).into(),
        (&second).into(),
    ];
    assert!(matches!(
        builder.reorder(&invalid),
        Err(BuildError::PrecedenceCycle {
            phase: ParsePhase::Block,
            ..
        })
    ));

    assert_eq!(builder.registration(&syntax), Some(handle));
    assert_eq!(builder.describe().unwrap(), original.describe());
    assert_eq!(builder.rule_count(), original.rules().len());
    assert!(
        builder
            .rules()
            .unwrap()
            .zip(original.rules())
            .all(|(current, (_, previous))| current.same(previous))
    );

    // The same visible order could be produced by flattening the previous constraints.
    builder.before(&first, &second).unwrap();
    assert!(matches!(
        builder.build(),
        Err(BuildError::PrecedenceCycle {
            phase: ParsePhase::Block,
            ..
        })
    ));
}

#[test]
fn exact_orders_preserve_explicit_constraints_in_every_phase() {
    let mut syntax = text_plugin();
    let first = InlineRule::new(b"x", |_, _| Ok(None)).named("first");
    let second = InlineRule::new(b"x", |_, _| Ok(None)).named("second");
    let fallback = line_fallback();
    syntax.add(&first).add(&second).add(&fallback);

    let mut builder = GrammarBuilder::new();
    builder.add(&syntax).unwrap();
    builder.before(&second, &first).unwrap();

    let valid = [(&second).into(), (&first).into(), (&fallback).into()];
    let invalid = [(&first).into(), (&second).into(), (&fallback).into()];

    for _ in 0..2 {
        assert!(matches!(
            builder.reorder(&invalid),
            Err(BuildError::PrecedenceCycle {
                phase: ParsePhase::Inline,
                ..
            })
        ));

        builder.reorder(&valid).unwrap();
        assert!(builder.rules().unwrap().zip(&valid).all(|(a, b)| a.same(b)));
    }
}

#[test]
fn accepted_exact_order_is_the_compiled_order_even_with_later_non_block_rules() {
    let mut syntax = text_plugin();
    let fallback = line_fallback();
    let ordinary = BlockRule::new(|_, _| Ok(None));
    let inline = InlineRule::new(b"x", |_, _| Ok(None));
    let text = TextRule::new(|_, _| Ok(()));
    syntax.add(&fallback).add(&text).add(&inline).add(&ordinary);

    let mut builder = GrammarBuilder::new();
    builder.add(&syntax).unwrap();
    let order = [ordinary.into(), fallback.into(), inline.into(), text.into()];
    builder.reorder(&order).unwrap();

    let resolved = builder.resolve().unwrap();
    assert_eq!(resolved.rules().len(), order.len());
    assert!(
        resolved
            .rules()
            .zip(&order)
            .all(|((_, rule), requested)| rule.same(requested))
    );
}

#[test]
fn mutation_and_rejected_changes_preserve_existing_snapshots() {
    let mut plugin = plugin();

    let rule = InlineRule::new(b"x", |input, _| {
        Ok(Some(InlineMatch::literal(input.position + 1)))
    });

    plugin.add(&rule);

    let mut builder = GrammarBuilder::new();
    let registration = builder.add(&plugin).unwrap();

    let resolved = builder.resolve().unwrap();
    let description = resolved.describe();
    let original = resolved.compile();

    let mut duplicate = SyntaxPlugin::new(&Declaration::new("duplicate"));
    duplicate.add(&rule);

    assert!(builder.add(&duplicate).is_err());

    let missing = InlineRule::new(b"x", |_, _| Ok(None));

    assert!(builder.before(&rule, &missing).is_err());

    assert_eq!(builder.resolve().unwrap().describe(), description);

    plugin.add(InlineRule::new(b"y", |input, _| {
        Ok(Some(InlineMatch::decoded_text(
            input.position + 1,
            "changed".into(),
        )))
    }));

    assert_eq!(builder.registration(&plugin), Some(registration.clone()));
    assert!(matches!(
        builder.add(&plugin),
        Err(BuildError::Duplicate { .. })
    ));
    let mut removable = builder.clone();
    removable.remove(&registration).unwrap();

    assert!(removable.remove(&registration).is_err());

    let parser = Parser::new(&builder.build().unwrap());

    drop(original);

    assert_eq!(
        parser
            .parse_inline("y")
            .unwrap()
            .children()
            .next()
            .unwrap()
            .payload::<Text>(),
        Some(&Text("y".into()))
    );
}

#[test]
fn removing_a_provider_chain_preserves_reordered_constraints_and_snapshot_identity() {
    let first = InlineRule::new(b"x", |_, _| Ok(None)).named("first");
    let last = InlineRule::new(b"x", |_, _| Ok(None)).named("last");
    let extra = InlineRule::new(b"!", |_, _| Ok(None)).named("extra");
    let provider = SyntaxPlugin::from_rule(&Declaration::new("provider"), &extra);
    let mut feature = SyntaxPlugin::new(&Declaration::new("feature"));
    feature.require(&provider);

    let mut builder = GrammarBuilder::new();
    let handle = builder.add(&feature).unwrap();
    let fallback = line_fallback();
    let mut base = text_plugin();
    base.add(&last).add(&first).add(&fallback);
    builder.add(&base).unwrap();
    builder.before(&first, &last).unwrap();
    builder.before(&first, &extra).unwrap();

    builder
        .reorder(&[
            (&first).into(),
            (&extra).into(),
            (&last).into(),
            (&fallback).into(),
        ])
        .unwrap();

    let snapshot = builder.clone();
    builder.remove(&handle).unwrap();

    assert_eq!(snapshot.resolve().unwrap().rules().len(), 4);
    assert_eq!(builder.resolve().unwrap().rules().len(), 3);
    assert!(builder.before(&extra, &last).is_err());
    builder.before(&last, &first).unwrap();
    assert!(matches!(
        builder.resolve(),
        Err(BuildError::PrecedenceCycle { .. })
    ));
}

#[test]
fn providers_live_until_their_last_consumer_or_explicit_registration_is_removed() {
    let mut builder = GrammarBuilder::new();
    builder.add(&plugin()).unwrap();
    let shared = SyntaxPlugin::from_rule(
        &Declaration::new("shared"),
        InlineRule::new(b"!", |_, _| Ok(None)).named("shared"),
    );

    let mut first = SyntaxPlugin::new(&Declaration::new("first"));
    first.require(&shared);
    let mut second = SyntaxPlugin::new(&Declaration::new("second"));
    second.require(&shared);

    let original = builder.rule_count();
    let a = builder.add(&first).unwrap();
    let b = builder.add(&second).unwrap();
    assert_eq!(builder.rule_count(), original + 1);
    assert!(builder.registration(&shared).is_none());

    builder.remove(&a).unwrap();
    assert_eq!(builder.rule_count(), original + 1);
    builder.remove(&b).unwrap();
    assert_eq!(builder.rule_count(), original);

    let a = builder.add(&first).unwrap();
    let explicit = builder.add(&shared).unwrap();
    builder.remove(&a).unwrap();
    assert_eq!(builder.rule_count(), original + 1);
    builder.remove(&explicit).unwrap();
    assert_eq!(builder.rule_count(), original);
}

#[test]
fn a_conflicting_dependency_rolls_back_the_entire_registration() {
    let shared = SyntaxPlugin::new(&Declaration::new("shared"));
    let mut different = shared.clone();
    different.add(InlineRule::new(b"x", |_, _| Ok(None)));

    let mut first = plugin();
    first.require(&shared);
    let mut nested = SyntaxPlugin::new(&Declaration::new("nested"));
    nested.require(&different);
    let mut second = SyntaxPlugin::new(&Declaration::new("second"));
    second.require(&nested);

    let mut builder = GrammarBuilder::new();
    builder.add(&first).unwrap();
    let before = builder.resolve().unwrap().describe();

    assert!(matches!(
        builder.add(&second),
        Err(BuildError::Duplicate { .. })
    ));

    assert_eq!(builder.resolve().unwrap().describe(), before);

    builder.remove_plugin(&first).unwrap();
    builder.add(&second).unwrap();
    assert_eq!(builder.plugins().len(), 3);
    builder.remove_plugin(&second).unwrap();
    assert_eq!(builder.plugins().len(), 0);
}

#[test]
fn duplicate_rule_ids_across_plugins_reject_the_entire_registration() {
    let id = RuleId::<Block>::new("custom", "heading");
    let mut original = plugin();
    original.add(BlockRule::new(|_, _| Ok(None)).identified_by(id));

    let mut builder = GrammarBuilder::new();
    let handle = builder.add(&original).unwrap();
    let before = builder.describe().unwrap();
    let count = builder.rule_count();

    let mut conflicting = SyntaxPlugin::new(&Declaration::new("extension"));
    conflicting.add(InlineRule::new(b"x", |_, _| Ok(None)));
    conflicting.add(
        BlockRule::new(|_, _| Ok(None))
            .named("alternative")
            .identified_by(id),
    );

    assert!(matches!(
        builder.add(&conflicting),
        Err(BuildError::DuplicateName { .. })
    ));
    assert!(builder.registration(&conflicting).is_none());
    assert_eq!(builder.registration(&original), Some(handle));
    assert_eq!(builder.rule_count(), count);
    assert_eq!(builder.resolve().unwrap().describe(), before);
}

#[test]
fn profile_order_selects_active_rules_and_rejects_partial_or_duplicate_keys_atomically() {
    let mut syntax = text_plugin();
    let fallback = RuleId::<Block>::new("example", "fallback");
    let first = RuleId::<Inline>::new("example", "first");
    let second = RuleId::<Inline>::new("example", "second");
    let optional = RuleId::<Inline>::new("example", "optional");

    syntax.add(line_fallback().identified_by(fallback));
    syntax.add(InlineRule::new(b"x", |_, _| Ok(None)).identified_by(first));
    syntax.add(InlineRule::new(b"x", |_, _| Ok(None)).identified_by(second));

    let mut builder = GrammarBuilder::new();
    builder.add(&syntax).unwrap();
    builder
        .apply_order(&[second.key(), optional.key(), first.key(), fallback.key()])
        .unwrap();

    let keys: Vec<_> = builder
        .rules()
        .unwrap()
        .map(|rule| rule.key().unwrap())
        .collect();
    assert_eq!(keys, [second.key(), first.key(), fallback.key()]);

    assert!(builder.apply_order(&[first.key(), fallback.key()]).is_err());
    assert!(
        builder
            .apply_order(&[first.key(), first.key(), fallback.key()])
            .is_err()
    );
    assert!(
        builder
            .rules()
            .unwrap()
            .filter_map(|rule| rule.key())
            .eq(keys)
    );
}

#[test]
fn plugin_registration_checks_rule_paths_before_installing_providers() {
    let invalid = RuleId::<Inline>::new("example", "nested/name");
    let provider = SyntaxPlugin::from_rule(
        &Declaration::new("provider"),
        InlineRule::new(b"x", |_, _| Ok(None)).identified_by(invalid),
    );
    let mut syntax = plugin();
    syntax.require(&provider);

    let mut builder = GrammarBuilder::new();
    assert!(matches!(
        builder.add(&syntax),
        Err(BuildError::Missing { .. })
    ));
    assert_eq!(builder.plugins().len(), 0);
    assert_eq!(builder.rule_count(), 0);
}

#[test]
fn identical_rule_addresses_can_be_ordered_independently_in_each_phase() {
    let mut syntax = plugin();

    for name in ["first", "second"] {
        syntax.add(BlockRule::new(|_, _| Ok(None)).identified_by(RuleId::new("custom", name)));
        syntax
            .add(InlineRule::new(b"x", |_, _| Ok(None)).identified_by(RuleId::new("custom", name)));
        syntax.add(TextRule::new(|_, _| Ok(())).identified_by(RuleId::new("custom", name)));
    }

    let mut builder = GrammarBuilder::new();
    builder.add(&syntax).unwrap();
    builder
        .before_id(
            RuleId::<Block>::new("custom", "second"),
            RuleId::new("custom", "first"),
        )
        .unwrap();
    builder
        .before_id(
            RuleId::<Inline>::new("custom", "first"),
            RuleId::new("custom", "second"),
        )
        .unwrap();
    builder
        .before_id(
            RuleId::<TextPhase>::new("custom", "second"),
            RuleId::new("custom", "first"),
        )
        .unwrap();

    let resolved = builder.resolve().unwrap();
    let order = |phase| {
        resolved
            .rules()
            .filter(|(_, rule)| rule.phase() == phase)
            .filter_map(|(_, rule)| rule.name())
            .collect::<Vec<_>>()
    };

    assert_eq!(order(ParsePhase::Block), ["second", "first"]);
    assert_eq!(order(ParsePhase::Inline), ["first", "second"]);
    assert_eq!(order(ParsePhase::Text), ["second", "first"]);
}

#[test]
fn before_id_resolves_the_current_implementation_after_re_registration() {
    let first = RuleId::<Inline>::new("custom", "replacement");
    let second = RuleId::<Inline>::new("custom", "default");
    let mut base = plugin();
    base.add(
        InlineRule::new(b"x", |input, _| {
            Ok(Some(InlineMatch::literal(input.position + 1)))
        })
        .identified_by(second),
    );

    let mut builder = GrammarBuilder::new();
    builder.add(&base).unwrap();
    let declaration = Declaration::new("replacement");

    for value in ["one", "two"] {
        let mut replacement = SyntaxPlugin::new(&declaration);
        replacement.add(
            InlineRule::new(b"x", move |input, _| {
                Ok(Some(InlineMatch::decoded_text(
                    input.position + 1,
                    value.into(),
                )))
            })
            .identified_by(first),
        );

        let handle = builder.add(&replacement).unwrap();
        builder.before_id(first, second).unwrap();

        let parser = builder.clone().build_parser().unwrap();
        let document = parser.parse_inline("x").unwrap();
        assert_eq!(
            document.first_child().unwrap().payload::<Text>(),
            Some(&Text(value.into()))
        );

        builder.remove(&handle).unwrap();
        assert!(matches!(
            builder.before_id(first, second),
            Err(BuildError::Missing { .. })
        ));
        assert!(matches!(
            builder.before_id(second, first),
            Err(BuildError::Missing { .. })
        ));
        assert!(builder.resolve().is_ok());
    }
}

#[test]
fn rule_names_are_checked_per_plugin_and_phase() {
    for (named, expected_error) in [(true, true), (false, false)] {
        let mut plugin = plugin();

        for marker in [b"x" as &'static [u8], b"y"] {
            let rule = InlineRule::new(marker, |_, _| Ok(None));
            plugin.add(if named { rule.named("rule") } else { rule });
        }

        let mut builder = GrammarBuilder::new();
        builder.add(&plugin).unwrap();

        assert_eq!(
            matches!(builder.build(), Err(BuildError::DuplicateName { .. })),
            expected_error
        );
    }
}

#[test]
fn shared_name_checks_keep_parser_diagnostics_and_rule_error_priority() {
    let root = Declaration::group("generic");
    let nested = root.group("nested");
    let first = SyntaxPlugin::new(&nested.plugin("same"));
    let mut second = SyntaxPlugin::new(&nested.plugin("same"));

    for rule_collision in [false, true] {
        if rule_collision {
            for marker in [b"a" as &'static [u8], b"b"] {
                second.add(InlineRule::new(marker, |_, _| Ok(None)).named("rule"));
            }
        }

        let mut builder = GrammarBuilder::new();

        builder.add(&plugin()).unwrap();
        builder.add(&first).unwrap();
        builder.add(&second).unwrap();

        let expected = if rule_collision {
            BuildError::DuplicateName {
                scope: "generic/nested/same / inline".into(),
                name: "rule".into(),
            }
        } else {
            BuildError::DuplicateName {
                scope: "generic/nested".into(),
                name: "same".into(),
            }
        };

        assert!(matches!(builder.build(), Err(error) if error == expected));
    }
}

#[test]
fn text_and_block_context_capabilities_can_be_composed_independently() {
    use markdown_parser::rules::{
        ParseState,
        block::{BlockInput, BlockPolicy, LineIndex},
    };

    struct Preserve;

    impl BlockPolicy for Preserve {
        fn after_match(
            &self,
            _: &BlockInput<'_>,
            end: LineIndex,
            _: &mut ParseState,
        ) -> Result<LineIndex, markdown_parser::ParseError> {
            Ok(end)
        }
    }

    let mut source = plugin();
    source.block_policy(Preserve);
    let mut text = SyntaxPlugin::new(&Declaration::new("text-only"));
    text.inherit_text_from(&source).unwrap();
    let mut blocks = SyntaxPlugin::new(&Declaration::new("blocks-only"));
    blocks.inherit_block_policy_from(&source).unwrap();
    blocks.add(line_fallback());
    let mut builder = GrammarBuilder::new();
    builder.add(&text).unwrap();
    builder.add(&blocks).unwrap();

    let document = Parser::new(&builder.build().unwrap())
        .parse_inline("text")
        .unwrap();

    assert_eq!(
        document.children().next().unwrap().payload::<Text>(),
        Some(&Text("text".into()))
    );

    assert!(text.inherit_text_from(&source).is_err());
    assert!(blocks.inherit_block_policy_from(&source).is_err());
    let empty = SyntaxPlugin::new(&Declaration::new("no-context"));

    assert!(blocks.inherit_text_from(&empty).is_err());
    assert!(text.inherit_block_policy_from(&empty).is_err());
}
