//! Rule precedence for CommonMark and derived profiles.

use markdown_grammar::RuleOrder;
use markdown_parser::{
    BuildError,
    grammar::{Block, Inline, RuleId},
};

const FENCE: RuleId<Block> = RuleId::new("commonmark/fence", "fence");
const CODE: RuleId<Inline> = RuleId::new("commonmark/code", "code");
const EMPHASIS: RuleId<Inline> = RuleId::new("commonmark/emphasis", "emphasis");
const HTML_INLINE: RuleId<Inline> = RuleId::new("commonmark/html", "html");

pub fn commonmark() -> Result<RuleOrder, BuildError> {
    let mut order = RuleOrder::default();

    order.block().append([
        RuleId::new("commonmark/references", "definition"),
        RuleId::new("commonmark/core", "blank"),
        FENCE,
        RuleId::new("commonmark/indented", "indented"),
        RuleId::new("commonmark/html", "html"),
        RuleId::new("commonmark/heading", "heading"),
        RuleId::new("commonmark/thematic", "thematic"),
        RuleId::new("commonmark/quote", "quote"),
        RuleId::new("commonmark/list", "list"),
        RuleId::new("commonmark/core", "paragraph"),
    ])?;

    order.inline().append([
        RuleId::new("commonmark/escape", "escape"),
        CODE,
        EMPHASIS,
        RuleId::new("commonmark/link", "link"),
        RuleId::new("commonmark/image", "image"),
        RuleId::new("commonmark/references", "close"),
        RuleId::new("commonmark/autolink", "autolink"),
        HTML_INLINE,
        RuleId::new("commonmark/entity", "entity"),
        RuleId::new("commonmark/newline", "newline"),
    ])?;

    Ok(order)
}

pub fn standard() -> Result<RuleOrder, BuildError> {
    let mut order = commonmark()?;

    order.block().before(
        FENCE,
        [
            RuleId::new("extensions/table", "table"),
            RuleId::new("extensions/math", "math"),
        ],
    )?;

    let mut rules = order.inline();
    rules.before(CODE, [RuleId::new("extensions/math", "math")])?;

    rules.before(
        EMPHASIS,
        [
            RuleId::new("extensions/strikethrough", "strikethrough"),
            RuleId::new("extensions/mark", "mark"),
        ],
    )?;

    rules.before(HTML_INLINE, [RuleId::new("extensions/linkify", "linkify")])?;

    order
        .text()
        .append([RuleId::new("extensions/linkify", "linkify")])?;

    Ok(order)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moving_rules_only_changes_the_derived_order() {
        let base = standard().unwrap();
        let mut next = base.clone();

        next.inline()
            .move_before(
                RuleId::new("commonmark/escape", "escape"),
                [RuleId::new("extensions/math", "math"), EMPHASIS],
            )
            .unwrap();

        assert_eq!(next.inline[0], "extensions/math/math");
        assert_eq!(next.inline[1], "commonmark/emphasis/emphasis");
        assert_eq!(base.inline[0], "commonmark/escape/escape");
        assert_eq!(next.block, base.block);
        assert_eq!(next.inline.len(), base.inline.len());
    }

    #[test]
    fn anchors_are_phase_specific() {
        let mut order = standard().unwrap();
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
        let mut order = standard().unwrap();
        let original = order.clone();

        let result = order.text().append([
            RuleId::new("test/extra", "text"),
            RuleId::new("extensions/linkify", "linkify"),
        ]);

        assert!(matches!(result, Err(BuildError::Duplicate { element })
            if element == "text rule extensions/linkify/linkify"));
        assert_eq!(order, original);
    }

    #[test]
    fn rejects_duplicates_within_an_insertion() {
        let mut order = commonmark().unwrap();
        let original = order.clone();
        let extra = RuleId::new("test/extra", "code");

        let result = order.inline().before(CODE, [extra, extra]);
        assert!(matches!(result, Err(BuildError::Duplicate { .. })));
        assert_eq!(order, original);
    }

    #[test]
    fn a_failed_move_preserves_the_original_order() {
        let mut order = commonmark().unwrap();
        let original = order.clone();
        let missing = RuleId::new("test/extra", "code");

        let result = order.inline().move_before(CODE, [EMPHASIS, missing]);
        assert!(matches!(result, Err(BuildError::Missing { .. })));
        assert_eq!(order, original);

        let result = order.inline().move_before(CODE, [EMPHASIS, CODE]);
        assert!(matches!(result, Err(BuildError::PrecedenceCycle { .. })));
        assert_eq!(order, original);
    }
}
