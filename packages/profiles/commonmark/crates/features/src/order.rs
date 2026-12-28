//! Rule precedence for CommonMark and derived profiles.

use markdown_grammar::RuleOrder;
use markdown_parser::{
    BuildError,
    grammar::{Block, Inline, RuleId},
};

pub const FENCE: RuleId<Block> = RuleId::new("commonmark/fence", "fence");
pub const CODE: RuleId<Inline> = RuleId::new("commonmark/code", "code");
pub const EMPHASIS: RuleId<Inline> = RuleId::new("commonmark/emphasis", "emphasis");
pub const HTML_INLINE: RuleId<Inline> = RuleId::new("commonmark/html", "html");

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

#[cfg(test)]
mod tests {
    use super::*;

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
