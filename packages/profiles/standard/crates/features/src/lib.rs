//! Opt-in extensions for grammars derived from CommonMark.
#![forbid(unsafe_code)]

use markdown_commonmark_features::order::{
    commonmark,
    rules::{CODE, EMPHASIS, FENCE, HTML_INLINE},
};
use markdown_extensions_syntax::rules;
use markdown_grammar::{CatalogBuilder, RuleOrder};
use markdown_parser::BuildError;

pub const ORDER: &str = "standard";

pub mod extensions {
    use markdown_extensions_contracts::Feature;
    use markdown_grammar::Plugin;

    pub const fn math() -> Plugin<'static> {
        const { Plugin::new(Feature::Math.key()).unwrap() }
    }

    pub const fn mark() -> Plugin<'static> {
        const { Plugin::new(Feature::Mark.key()).unwrap() }
    }

    pub const fn strikethrough() -> Plugin<'static> {
        const { Plugin::new(Feature::Strikethrough.key()).unwrap() }
    }

    pub const fn table() -> Plugin<'static> {
        const { Plugin::new(Feature::Table.key()).unwrap() }
    }

    pub const fn linkify() -> Plugin<'static> {
        const { Plugin::new(Feature::Linkify.key()).unwrap() }
    }
}

pub fn register(builder: &mut CatalogBuilder) -> Result<(), BuildError> {
    register_plugins(builder)?;
    builder.register_order(ORDER, rule_order()?)
}

pub fn register_plugins(builder: &mut CatalogBuilder) -> Result<(), BuildError> {
    use markdown_extensions_contracts::Feature;

    for &feature in Feature::ALL {
        builder.export_plugin(
            Feature::GROUP,
            feature.member(),
            markdown_extensions_syntax::plugin(feature),
        )?;
    }

    Ok(())
}

pub fn rule_order() -> Result<RuleOrder, BuildError> {
    let mut order = commonmark()?;

    order
        .block()
        .before(FENCE, [rules::TABLE, rules::BLOCK_MATH])?;

    let mut inline = order.inline();
    inline.before(CODE, [rules::INLINE_MATH])?;
    inline.before(EMPHASIS, [rules::STRIKETHROUGH, rules::MARK])?;
    inline.before(HTML_INLINE, [rules::INLINE_LINKIFY])?;

    order.text().append([rules::TEXT_LINKIFY])?;

    Ok(order)
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_parser::grammar::RuleId;

    #[test]
    fn moving_rules_only_changes_the_derived_order() {
        let base = rule_order().unwrap();
        let mut next = base.clone();

        let math = rules::INLINE_MATH;
        let escape = RuleId::new("commonmark/escape", "escape");
        let link = RuleId::new("commonmark/link", "link");

        next.inline().move_before(escape, [math, EMPHASIS]).unwrap();

        assert_ne!(next, base);
        assert_eq!(base, rule_order().unwrap());

        next.inline().move_before(CODE, [math]).unwrap();
        next.inline().move_before(link, [EMPHASIS]).unwrap();
        assert_eq!(next, base);
    }

    #[test]
    fn anchors_are_phase_specific() {
        let mut order = rule_order().unwrap();
        let original = order.clone();

        let result = order.inline().before(
            RuleId::new("commonmark/fence", "fence"),
            [RuleId::new("test/extra", "code")],
        );

        assert!(matches!(result, Err(BuildError::Missing { element })
            if element == "inline rule commonmark/fence/fence"));
        assert_eq!(order, original);
    }

    #[test]
    fn rejects_duplicate_rules_in_the_same_phase() {
        let mut order = rule_order().unwrap();
        let original = order.clone();

        let result = order
            .text()
            .append([RuleId::new("test/extra", "text"), rules::TEXT_LINKIFY]);

        assert!(matches!(result, Err(BuildError::Duplicate { element })
            if element == "text rule extensions/linkify/linkify"));
        assert_eq!(order, original);
    }
}
