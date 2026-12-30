//! Rule precedence for CommonMark and derived profiles.

pub use markdown_commonmark_syntax::rules;
use markdown_grammar::RuleOrder;
use markdown_parser::BuildError;

pub fn commonmark() -> Result<RuleOrder, BuildError> {
    use rules::*;

    let mut order = RuleOrder::default();

    order.block().append([
        DEFINITION, BLANK, FENCE, INDENTED, HTML_BLOCK, HEADING, THEMATIC, QUOTE, LIST, PARAGRAPH,
    ])?;

    order.inline().append([
        ESCAPE,
        CODE,
        EMPHASIS,
        LINK,
        IMAGE,
        CLOSE,
        AUTOLINK,
        HTML_INLINE,
        ENTITY,
        NEWLINE,
    ])?;

    Ok(order)
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_parser::grammar::RuleId;
    use rules::*;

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
