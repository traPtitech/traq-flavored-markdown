use super::prefix::PrefixCache;
use super::{
    BlockEnd, BlockInput, BlockMatch, DraftContent, DraftNode, Following, LineIndex, Lines,
    ResolvedBlock, ResolvedContent,
};

use crate::{
    ParseError,
    engine::{
        Budget, Grammar, ParsePhase, ParseState, inline,
        source::{SourceView, ViewRange},
        syntax::SyntaxCapture,
    },
};

fn blank(text: &str) -> bool {
    text.bytes().all(|b| b == b' ' || b == b'\t')
}

struct BlockBatch {
    nodes: Vec<ResolvedBlock>,
    metadata: ParseState,
}

pub(in crate::engine) fn parse(
    source: &SourceView,
    grammar: &Grammar,
    budget: &mut Budget,
    state: &mut ParseState,
    capture: &mut SyntaxCapture,
) -> Result<crate::engine::syntax::ParsedNodes, ParseError> {
    let expanded;

    let source = if source.text().contains('\t') {
        budget.spend(source.text().len())?;
        expanded = source.expand_tabs();
        &expanded
    } else {
        source
    };

    let batch = tokenize(source, grammar, budget, state, capture, 0)?;

    resolve_inlines(
        batch.nodes,
        grammar,
        budget,
        state,
        0,
        source.captures_syntax(),
    )
}

fn tokenize(
    source: &SourceView,
    grammar: &Grammar,
    budget: &mut Budget,
    state: &mut ParseState,
    capture: &mut SyntaxCapture,
    depth: usize,
) -> Result<BlockBatch, ParseError> {
    scan(source, grammar, budget, depth, &[])?.resolve(grammar, budget, state, capture, depth)
}

/// Accepted child matches retain their commits until their parent is accepted.
pub struct ChildBlocks {
    matches: Vec<BlockMatch>,
    metadata: ParseState,
    consumed: usize,
}

impl ChildBlocks {
    /// Number of projected source lines accepted by the children.
    pub fn len(&self) -> usize {
        self.consumed
    }

    pub fn is_empty(&self) -> bool {
        self.consumed == 0
    }

    pub fn into_content(self) -> DraftContent {
        DraftContent::Parsed(Box::new(self))
    }

    fn resolve(
        self,
        grammar: &Grammar,
        budget: &mut Budget,
        state: &mut ParseState,
        capture: &mut SyntaxCapture,
        depth: usize,
    ) -> Result<BlockBatch, ParseError> {
        let mut nodes = Vec::new();

        for found in self.matches {
            capture.extend(found.detached_markers, budget)?;

            for commit in found.commits {
                commit(state, budget)?;
            }

            if let Some(node) = found.node {
                nodes.push(resolve_blocks(
                    node, grammar, budget, state, capture, depth,
                )?);
            }
        }

        Ok(BlockBatch {
            nodes,
            metadata: self.metadata,
        })
    }
}

impl BlockInput<'_> {
    /// Project one range per child line. A continuation index marks a line
    /// where starting a new child would cross the enclosing block's boundary.
    pub fn children(
        &self,
        ranges: &[ViewRange],
        continuations: &[LineIndex],
        budget: &mut Budget,
    ) -> Result<ChildBlocks, ParseError> {
        let depth = self.depth + 1;
        budget.nesting(depth)?;

        if !self.container
            || continuations.first() == Some(&LineIndex::new(0))
            || continuations
                .last()
                .is_some_and(|index| index.get() >= ranges.len())
            || continuations.windows(2).any(|pair| pair[0] >= pair[1])
        {
            return Err(ParseError::InternalError);
        }

        let view = self.source.join(ranges)?;

        // A missing newline would shift all subsequent continuation indices.
        for (index, range) in ranges.iter().enumerate() {
            let text = &self.source[range.clone()];
            let body = text.strip_suffix('\n');

            if (body.is_none() && index + 1 < ranges.len()) || body.unwrap_or(text).contains('\n') {
                return Err(ParseError::InternalError);
            }
        }

        let mut children = scan(&view, self.grammar, budget, depth, continuations)?;
        if continuations
            .binary_search(&LineIndex::new(children.consumed))
            .is_err()
        {
            children.consumed = ranges.len();
        }

        Ok(children)
    }
}

fn scan(
    source: &SourceView,
    grammar: &Grammar,
    budget: &mut Budget,
    depth: usize,
    continuations: &[LineIndex],
) -> Result<ChildBlocks, ParseError> {
    let lines = block_lines(source, budget, depth)?;
    let input = BlockInput {
        source,
        lines: Lines::new(&lines),
        start: LineIndex::new(0),
        first: LineIndex::new(0),
        grammar,
        depth,
        continuations,
        container: false,
        prefixes: &PrefixCache::default(),
    };

    scan_from(input, budget)
}

pub(super) fn block_lines(
    source: &SourceView,
    budget: &mut Budget,
    depth: usize,
) -> Result<Vec<ViewRange>, ParseError> {
    budget.nesting(depth)?;
    budget.spend(source.work_len())?;

    let mut lines: Vec<_> = source.line_ranges().collect();

    if lines.last().is_some_and(|line| {
        let text = &source[line.clone()];
        !text.ends_with('\n') && blank(text)
    }) {
        lines.pop();
    }

    Ok(lines)
}

pub(super) fn scan_from(
    mut input: BlockInput<'_>,
    budget: &mut Budget,
) -> Result<ChildBlocks, ParseError> {
    let mut matches = vec![];
    let mut metadata = ParseState::default();
    let mut position = input.first;

    while position < input.lines.end() {
        input.continuations =
            &input.continuations[input.continuations.partition_point(|line| *line < position)..];

        if input.continuations.first() == Some(&position) {
            break;
        }

        budget.token()?;
        input.start = position;

        let (found, end) = match_block(&input, budget)?;
        position = end;

        if found.following == Following::Policy
            && let Some(policy) = input.grammar.block_policy()
        {
            let next = policy.after_match(&input, position, &mut metadata)?;

            let boundary = input.continuations.partition_point(|line| *line < position);

            if next < position
                || next > input.lines.end()
                || input
                    .continuations
                    .get(boundary)
                    .is_some_and(|line| next > *line)
            {
                return Err(ParseError::InternalError);
            }

            position = next;
        }

        matches.push(found);
    }

    Ok(ChildBlocks {
        matches,
        metadata,
        consumed: position - input.first,
    })
}

fn match_block(
    input: &BlockInput<'_>,
    budget: &mut Budget,
) -> Result<(BlockMatch, LineIndex), ParseError> {
    // An immediate match may inspect only lines belonging to this container.
    // Only the accepted rule can continue into a line with a missing prefix.
    let bounded;
    let start = if let Some(&limit) = input
        .continuations
        .first()
        .filter(|&&line| line < input.lines.end())
    {
        bounded = input
            .source
            .join(&[input.source.offset(0)?..input.lines[limit].start])?;
        BlockInput {
            source: &bounded,
            lines: input.lines.before(limit),
            continuations: &[],
            ..*input
        }
    } else {
        *input
    };

    let offset = input.lines[input.start].start;
    let position = input.source.span_for(offset..offset)?.start;

    for entry in input.grammar.block_rules() {
        budget.spend(1)?;
        let at_rule = |error: ParseError| error.at_rule(ParsePhase::Block, entry.name(), position);
        let invalid =
            |reason| ParseError::invalid_rule(ParsePhase::Block, entry.name(), position, reason);

        let Some(mut found) = entry.parse(&start, budget).map_err(at_rule)? else {
            continue;
        };

        let limit = match found.end {
            BlockEnd::Complete(_) => start.lines.end(),
            BlockEnd::Leaf(_) | BlockEnd::Container(_) => input.lines.end(),
        };

        let container = matches!(found.end, BlockEnd::Container(_));

        if let BlockEnd::Container(finish) | BlockEnd::Leaf(finish) = found.end {
            let mut result = finish(
                &BlockInput {
                    container,
                    ..*input
                },
                budget,
            )
            .map_err(at_rule)?;

            if !found.commits.is_empty() {
                found.commits.append(&mut result.commits);
                result.commits = found.commits;
            }

            if !found.detached_markers.is_empty() {
                found.detached_markers.append(&mut result.detached_markers);
                result.detached_markers = found.detached_markers;
            }

            if found.following == Following::Preserve {
                result.following = Following::Preserve;
            }

            found = result;
        }

        let BlockEnd::Complete(end) = found.end else {
            return Err(invalid(
                "an open block must finish with a complete match".to_owned(),
            ));
        };

        if end <= input.start || end > limit {
            return Err(invalid(format!(
                "block match must advance from {:?} within {limit:?}; got {end:?}",
                input.start
            )));
        }

        return Ok((found, end));
    }

    Err(ParseError::InternalError)
}

fn resolve_blocks(
    draft: DraftNode,
    grammar: &Grammar,
    budget: &mut Budget,
    state: &mut ParseState,
    capture: &mut SyntaxCapture,
    depth: usize,
) -> Result<ResolvedBlock, ParseError> {
    budget.nesting(depth)?;
    let mut metadata = ParseState::default();
    let mut syntax = draft.syntax;

    let content = match draft.content {
        DraftContent::Leaf => ResolvedContent::Leaf,

        DraftContent::Inline(source) => {
            if syntax.is_none() {
                syntax = source.syntax(&[source.range(0..source.text().len())?], &[], budget)?;
            }

            ResolvedContent::Inline(source)
        }

        DraftContent::Blocks(source) => {
            if syntax.is_none() {
                syntax = source.syntax(&[source.range(0..source.text().len())?], &[], budget)?;
            }

            let batch = tokenize(&source, grammar, budget, state, capture, depth + 1)?;
            metadata = batch.metadata;
            ResolvedContent::Nodes(batch.nodes)
        }

        DraftContent::Parsed(children) => {
            let batch = children.resolve(grammar, budget, state, capture, depth + 1)?;
            metadata = batch.metadata;
            ResolvedContent::Nodes(batch.nodes)
        }

        DraftContent::Nodes(children) => {
            let mut resolved = Vec::with_capacity(children.len());

            for child in children {
                resolved.push(resolve_blocks(
                    child,
                    grammar,
                    budget,
                    state,
                    capture,
                    depth + 1,
                )?);
            }

            ResolvedContent::Nodes(resolved)
        }
    };

    let mut node = ResolvedBlock {
        span: draft.span,
        payload: draft.payload,
        content,
        metadata,
        syntax,
    };

    if let Some(finish) = draft.finish {
        finish(&mut node);
    }

    Ok(node)
}

fn resolve_inlines(
    drafts: Vec<ResolvedBlock>,
    grammar: &Grammar,
    budget: &mut Budget,
    state: &ParseState,
    depth: usize,
    capture: bool,
) -> Result<crate::engine::syntax::ParsedNodes, ParseError> {
    budget.nesting(depth)?;

    let mut nodes = crate::engine::syntax::ParsedNodes::new(capture);

    for draft in drafts {
        let children = match draft.content {
            ResolvedContent::Leaf => crate::engine::syntax::ParsedNodes::new(capture),

            ResolvedContent::Inline(source) => {
                inline::parse(&source.restore_tabs(), grammar, budget, state)?
            }

            ResolvedContent::Nodes(children) => {
                resolve_inlines(children, grammar, budget, state, depth + 1, capture)?
            }
        };

        budget.node()?;
        nodes.push(draft.span, draft.payload, children, draft.syntax)?;
    }

    Ok(nodes)
}
