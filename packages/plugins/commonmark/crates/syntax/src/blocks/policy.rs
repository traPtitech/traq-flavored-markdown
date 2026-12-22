use markdown_parser::ParseError;
use markdown_parser::rules::ParseState;
use markdown_parser::rules::block::BlockInput;
use markdown_parser::rules::block::BlockPolicy;
use markdown_parser::rules::block::LineIndex;

#[derive(Default)]
pub(super) struct BlockSpacing {
    pub loose: bool,
}

impl BlockPolicy for super::CommonmarkBlocks {
    fn after_match(
        &self,
        input: &BlockInput<'_>,
        end: LineIndex,
        metadata: &mut ParseState,
    ) -> Result<LineIndex, ParseError> {
        let spacing = metadata.get_or_default::<BlockSpacing>();

        let separator = end < input.lines.end() && super::markers::blank(input.line(end));

        // Reference definitions count as siblings even though they emit no
        // node. Stop at the first line that could belong outside this item.
        if !spacing.loose && (separator || super::markers::blank(input.line(end - 1))) {
            spacing.loose = input
                .lines
                .indices(end..input.lines.end())
                .take_while(|&line| !input.is_continuation(line))
                .any(|line| !super::markers::blank(input.line(line)));
        }

        Ok(end + usize::from(separator))
    }
}
