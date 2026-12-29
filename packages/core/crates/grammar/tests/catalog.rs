use markdown_definitions::PluginDeclaration;
use markdown_grammar::{CatalogBuilder, GrammarCatalog, RuleOrder};
use markdown_parser::grammar::RuleId;
use markdown_parser::rules::block::BlockRule;
use markdown_parser::rules::inline::{InlineRule, TextRule};
use markdown_parser::{BuildError, SyntaxPlugin};

fn syntax(declaration: &PluginDeclaration) -> SyntaxPlugin {
    SyntaxPlugin::from_rule(
        declaration,
        InlineRule::new(b"!", |_, _| Ok(None))
            .identified_by(RuleId::new("custom/notes", "note"))
            .named("note marker"),
    )
}

fn order() -> RuleOrder {
    let mut order = RuleOrder::default();
    order
        .inline()
        .append([RuleId::new("custom/notes", "note")])
        .unwrap();
    order
}

#[test]
fn rejected_exports_leave_both_the_name_and_registration_ids_intact() {
    let mut builder = CatalogBuilder::new();
    let original = syntax(&PluginDeclaration::new("notes"));
    let other = syntax(&PluginDeclaration::new("other"));
    builder.export_plugin("custom", "notes", &original).unwrap();

    assert!(matches!(
        builder.export_plugin("custom", "notes", &other),
        Err(BuildError::Duplicate { .. })
    ));

    for (group, member) in [
        ("", "other"),
        ("custom", ""),
        ("custom/sub", "other"),
        ("custom", "sub/other"),
    ] {
        assert!(builder.export_plugin(group, member, &other).is_err());
    }

    let catalog = builder.build().unwrap();
    let description = catalog.describe();

    assert_eq!(description.plugins.len(), 1);
    assert_eq!(description.rules.len(), 1);
    let id = catalog.exports().plugins["custom"]["notes"];
    assert_eq!(description.plugins[id.index()].name, "notes");
    assert_eq!(id.index(), 0);
}

#[test]
fn shared_rules_have_an_order_but_cannot_be_selected_by_their_internal_key() {
    use markdown_grammar::{GrammarConfiguration, GrammarConfigurationError, PluginSelection};

    let provider = SyntaxPlugin::from_rule(
        &PluginDeclaration::new("shared"),
        InlineRule::new(b"]", |_, _| Ok(None)).identified_by(RuleId::new("custom/shared", "close")),
    );

    let mut notes = syntax(&PluginDeclaration::new("notes"));
    notes.require(&provider);

    let mut builder = CatalogBuilder::new();
    builder.export_plugin("custom", "notes", &notes).unwrap();
    builder.register_order("incomplete", order()).unwrap();
    let mut order = order();
    order
        .inline()
        .append([RuleId::new("custom/shared", "close")])
        .unwrap();
    builder.register_order("v1", order).unwrap();
    let catalog = builder.build().unwrap();

    let mut selection = GrammarConfiguration {
        order: "v1".into(),
        plugins: vec![PluginSelection {
            plugin: "custom/notes".into(),
            variant: None,
        }],
    };

    assert_eq!(selection.builder(&catalog).unwrap().rule_count(), 2);
    assert_eq!(catalog.describe().plugins.len(), 2);
    assert_eq!(GrammarCatalog::from(&catalog).plugin_exports.len(), 1);

    selection.order = "incomplete".into();
    assert!(matches!(
        selection.builder(&catalog),
        Err(GrammarConfigurationError::Selection { index: 0, cause: BuildError::Missing { element } })
            if element.contains("custom/shared/close") && element.contains("custom/notes") && element.contains("incomplete")
    ));

    selection.plugins[0].plugin = "custom/shared".into();
    assert!(matches!(
        selection.builder(&catalog),
        Err(GrammarConfigurationError::Selection { index: 0, .. })
    ));
}

#[test]
fn catalog_metadata_is_independent_of_plugin_registration_order() {
    let shared = SyntaxPlugin::new(&PluginDeclaration::new("shared"));
    let mut notes = syntax(&PluginDeclaration::group("custom").plugin("notes"));
    let mut links = SyntaxPlugin::from_rule(
        &PluginDeclaration::group("extras").plugin("links"),
        InlineRule::new(b"@", |_, _| Ok(None)).identified_by(RuleId::new("extras/links", "link")),
    );

    notes.require(&shared);
    links.require(&shared);

    let build = |exports: [(&str, &str, &SyntaxPlugin); 2]| {
        let mut builder = CatalogBuilder::new();

        for (group, member, plugin) in exports {
            builder.export_plugin(group, member, plugin).unwrap();
        }

        GrammarCatalog::from(&builder.build().unwrap())
    };

    let notes = ("custom", "notes", &notes);
    let links = ("extras", "links", &links);
    let catalog = build([notes, links]);

    assert_eq!(catalog, build([links, notes]));
    assert_eq!(catalog.plugins.len(), 3);
    assert_eq!(catalog.plugin_exports.len(), 2);

    for export in &catalog.plugin_exports {
        let plugin = &catalog.plugins[export.id.index()];
        assert_eq!(plugin.name, export.member);
        assert_eq!(
            catalog.groups[plugin.group.unwrap().index()].name,
            export.group
        );

        let rule = &catalog.rules[plugin.rules[0].index()];
        let expected = match export.member.as_str() {
            "notes" => "note",
            "links" => "link",
            _ => unreachable!(),
        };

        assert_eq!(rule.name.as_deref(), Some(expected));
    }
}

#[test]
fn profile_orders_can_precede_their_plugin_declarations() {
    let mut builder = CatalogBuilder::new();
    builder.register_order("v1", order()).unwrap();
    let notes = syntax(&PluginDeclaration::new("notes"));
    builder.export_plugin("custom", "notes", &notes).unwrap();

    let catalog = builder.build().unwrap();
    let metadata = GrammarCatalog::from(&catalog);
    assert_eq!(metadata.orders, ["v1"]);
    assert_eq!(metadata.rules[0].name.as_deref(), Some("note"));
}

#[test]
fn unresolved_rules_fail_when_the_catalog_is_built() {
    let mut missing = CatalogBuilder::new();
    missing.register_order("v1", order()).unwrap();
    assert!(matches!(missing.build(), Err(BuildError::Missing { .. })));
}

#[test]
fn duplicate_rules_fail_before_changing_the_order() {
    let mut repeated = order();
    let note = RuleId::new("custom/notes", "note");
    let other = RuleId::new("custom/notes", "other");

    for additions in [[other, note], [other, other]] {
        assert!(matches!(
            repeated.inline().append(additions),
            Err(BuildError::Duplicate { .. })
        ));
        assert_eq!(repeated, order());
    }
}

#[test]
fn variants_must_expose_the_same_rules_in_the_same_phases() {
    let mut builder = CatalogBuilder::new();
    let declaration = PluginDeclaration::new("notes");
    let mut registration = builder
        .export_plugin("custom", "notes", &syntax(&declaration))
        .unwrap();
    let alternate = SyntaxPlugin::from_rule(
        &declaration,
        TextRule::new(|_, _| Ok(())).identified_by(RuleId::new("custom/notes", "note")),
    );

    registration.variant("alternate", &alternate).unwrap();

    assert!(matches!(
        builder.build(),
        Err(BuildError::Missing { element }) if element.contains("custom/notes variant alternate")
    ));
}

#[test]
fn a_rule_name_can_be_shared_between_phases_but_must_be_unique_within_one() {
    let mut notes = syntax(&PluginDeclaration::new("notes"));
    notes.add(TextRule::new(|_, _| Ok(())).identified_by(RuleId::new("custom/notes", "note")));

    let mut valid = CatalogBuilder::new();
    valid.export_plugin("custom", "notes", &notes).unwrap();
    valid.build().unwrap();

    notes.add(TextRule::new(|_, _| Ok(())).identified_by(RuleId::new("custom/notes", "note")));
    let mut invalid = CatalogBuilder::new();
    invalid.export_plugin("custom", "notes", &notes).unwrap();
    assert!(matches!(
        invalid.build(),
        Err(BuildError::DuplicateName { .. })
    ));
}

#[test]
fn variants_preserve_the_fallback_rule() {
    let mut builder = CatalogBuilder::new();
    let declaration = PluginDeclaration::new("core");
    let paragraph = RuleId::new("custom/core", "paragraph");
    let fallback = BlockRule::fallback(|_, _| unreachable!()).identified_by(paragraph);
    let ordinary = BlockRule::new(|_, _| Ok(None)).identified_by(paragraph);
    let default = SyntaxPlugin::from_rule(&declaration, fallback);
    let alternate = SyntaxPlugin::from_rule(&declaration, ordinary);

    let mut registration = builder.export_plugin("custom", "core", &default).unwrap();
    registration.variant("alternate", &alternate).unwrap();

    assert!(matches!(builder.build(), Err(BuildError::Missing { .. })));
}

#[test]
fn diagnostic_name_conflicts_are_detected_even_with_distinct_ids() {
    let mut builder = CatalogBuilder::new();
    let mut notes = syntax(&PluginDeclaration::new("notes"));
    notes.add(
        InlineRule::new(b"?", |_, _| Ok(None))
            .identified_by(RuleId::new("custom/notes", "question"))
            .named("note marker"),
    );

    builder.export_plugin("custom", "notes", &notes).unwrap();

    assert!(matches!(
        builder.build(),
        Err(BuildError::DuplicateName { .. })
    ));
}

#[test]
fn an_export_requires_its_own_public_rule_ids() {
    let declaration = PluginDeclaration::new("notes");
    let label = InlineRule::new(b"!", |_, _| Ok(None)).named("note");
    let other = label
        .clone()
        .identified_by(RuleId::new("custom/other", "note"));

    for rule in [label, other] {
        let mut builder = CatalogBuilder::new();
        let notes = SyntaxPlugin::from_rule(&declaration, rule);
        builder.export_plugin("custom", "notes", &notes).unwrap();

        assert!(matches!(builder.build(), Err(BuildError::Missing { .. })));
    }
}
