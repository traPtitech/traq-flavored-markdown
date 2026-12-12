use markdown_parser::rules::inline::{DelimiterPolicy, InlineInput, InlineMatch};
use markdown_parser::{AnyPayload, ParseError, rules::Budget};
pub use markdown_syntax::delimiters::{paired, paired_rule, punctuation, whitespace};
use std::num::NonZeroUsize;

pub(super) fn emphasis(
    input: &InlineInput<'_>,
    budget: &mut Budget,
) -> Result<Option<InlineMatch>, ParseError> {
    paired(
        input,
        budget,
        NonZeroUsize::MIN,
        DelimiterPolicy {
            accepts: |opening, closing| {
                !((opening.close || closing.open)
                    && (opening.length + closing.length).is_multiple_of(3)
                    && (!opening.length.is_multiple_of(3) || !closing.length.is_multiple_of(3)))
            },
            cache_class: |run| (usize::from(run.open) * 3 + run.length % 3) as u8,
            single: || AnyPayload::new(markdown_commonmark_contracts::Emphasis {}),
            combined: Some(|| AnyPayload::new(markdown_commonmark_contracts::Strong {})),
        },
    )
}
