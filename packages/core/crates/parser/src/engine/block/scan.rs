use super::draft::ResolvedContent;
use super::prefix::PrefixCache;
use super::{
    BlockInput, BlockStart, CompletedBlock, ContainerInput, DraftContent, DraftNode, Following,
    LineIndex, Lines, ResolvedBlock,
};

use crate::{
    ParseError, Span,
    engine::{
        Budget, CompiledRules, ParsePhase, ParseState, inline,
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
    rules: &CompiledRules,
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

    let batch = tokenize(source, rules, budget, state, capture, 0)?;

    resolve_inlines(
        batch.nodes,
        rules,
        budget,
        state,
        0,
        source.captures_syntax(),
    )
}

fn tokenize(
    source: &SourceView,
    rules: &CompiledRules,
    budget: &mut Budget,
    state: &mut ParseState,
    capture: &mut SyntaxCapture,
    depth: usize,
) -> Result<BlockBatch, ParseError> {
    scan(source, rules, budget, depth, &[])?.resolve(rules, budget, state, capture, depth)
}

struct AcceptedBlock {
    block: CompletedBlock,
    rule_name: Option<Box<str>>,
    position: usize,
}

/// Accepted child matches retain their commits until their parent is accepted.
pub struct ChildBlocks {
    matches: Vec<AcceptedBlock>,
    metadata: ParseState,
    consumed_lines: usize,
    consumed_span: Option<Span>,
}

impl ChildBlocks {
    /// Number of projected source lines accepted by the children.
    pub fn consumed_lines(&self) -> usize {
        self.consumed_lines
    }

    pub fn into_content(self) -> DraftContent {
        DraftContent::Parsed(Box::new(self))
    }

    fn resolve(
        self,
        rules: &CompiledRules,
        budget: &mut Budget,
        state: &mut ParseState,
        capture: &mut SyntaxCapture,
        depth: usize,
    ) -> Result<BlockBatch, ParseError> {
        let mut nodes = Vec::new();

        for accepted in self.matches {
            let block = accepted.block;
            capture.extend(block.detached_markers, budget)?;

            for commit in block.commits {
                commit(state, budget).map_err(|error| {
                    error.at_rule(
                        ParsePhase::Block,
                        accepted.rule_name.as_deref(),
                        accepted.position,
                    )
                })?;
            }

            if let Some(node) = block.node {
                nodes.push(resolve_blocks(node, rules, budget, state, capture, depth)?);
            }
        }

        Ok(BlockBatch {
            nodes,
            metadata: self.metadata,
        })
    }
}

impl ContainerInput<'_> {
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

        if continuations.first() == Some(&LineIndex::new(0))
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

        let mut children = scan(&view, self.rules, budget, depth, continuations)?;
        if continuations
            .binary_search(&LineIndex::new(children.consumed_lines))
            .is_err()
        {
            children.consumed_lines = ranges.len();
        }

        Ok(children)
    }
}

fn scan(
    source: &SourceView,
    rules: &CompiledRules,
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
        rules,
        depth,
        continuations,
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

        let accepted = match_block(&input, budget)?;
        position = accepted.block.end;

        if accepted.block.following == Following::Policy
            && let Some(policy) = input.rules.block_policy()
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

        matches.push(accepted);
    }

    // Include definitions that produced no node, but exclude rejected continuations.
    let consumed_span = if input.depth > 0 && position > input.first {
        let start = input.lines[input.first].start.get();
        let end = input.lines[position - 1].end.get();
        input.source.origin_bounds(start..end)
    } else {
        None
    };

    Ok(ChildBlocks {
        matches,
        metadata,
        consumed_lines: position - input.first,
        consumed_span,
    })
}

fn match_block(input: &BlockInput<'_>, budget: &mut Budget) -> Result<AcceptedBlock, ParseError> {
    // An immediate match may inspect only lines belonging to this container.
    // Only the accepted rule can continue into a line with a missing prefix.
    let bounded;
    let start_input = if let Some(&limit) = input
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
    let position = input.source.source_offset(offset)?.get();

    for entry in input.rules.block_rules() {
        budget.spend(1)?;
        let at_rule = |error: ParseError| error.at_rule(ParsePhase::Block, entry.name(), position);
        let invalid =
            |reason| ParseError::invalid_rule(ParsePhase::Block, entry.name(), position, reason);

        let Some(start) = entry.parse(&start_input, budget).map_err(at_rule)? else {
            continue;
        };

        let (block, limit) = match start {
            BlockStart::Complete(block) => (block, start_input.lines.end()),
            BlockStart::Leaf(finish) => {
                (finish(input, budget).map_err(at_rule)?, input.lines.end())
            }
            BlockStart::Container(finish) => (
                finish(&ContainerInput(*input), budget).map_err(at_rule)?,
                input.lines.end(),
            ),
        };

        let end = block.end;
        if end <= input.start || end > limit {
            return Err(invalid(format!(
                "block match must advance from {:?} within {limit:?}; got {end:?}",
                input.start
            )));
        }

        if let Some(node) = &block.node {
            validate_extent(node, input.span_until(end)?, budget, input.depth, &invalid)?;
        }

        let rule_name = if block.commits.is_empty() {
            None
        } else {
            entry.name().map(Box::from)
        };

        return Ok(AcceptedBlock {
            block,
            rule_name,
            position,
        });
    }

    Err(ParseError::InternalError)
}

// Check every draft before any commit runs. Projected children have already
// checked their own matches, including children of nested containers.
fn validate_extent(
    node: &DraftNode,
    parent: Span,
    budget: &Budget,
    depth: usize,
    invalid: &impl Fn(String) -> ParseError,
) -> Result<(), ParseError> {
    budget.nesting(depth)?;

    let span = node.span;
    if span.start < parent.start || span.start > span.end || span.end > parent.end {
        return Err(invalid(format!(
            "block span {span:?} must stay within {parent:?}"
        )));
    }

    let body = match &node.content {
        DraftContent::Leaf => None,
        DraftContent::Inline(source) | DraftContent::Blocks(source) => {
            source.origin_bounds(0..source.text().len())
        }
        DraftContent::Parsed(children) => children.consumed_span,
        DraftContent::Nodes(children) => {
            for child in children {
                validate_extent(child, span, budget, depth + 1, invalid)?;
            }

            None
        }
    };

    if let Some(body) = body
        && (body.start < span.start || body.end > span.end)
    {
        return Err(invalid(format!(
            "block body {body:?} must stay within {span:?}"
        )));
    }

    Ok(())
}

fn resolve_blocks(
    draft: DraftNode,
    rules: &CompiledRules,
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

            let batch = tokenize(&source, rules, budget, state, capture, depth + 1)?;
            metadata = batch.metadata;
            ResolvedContent::Nodes(batch.nodes)
        }

        DraftContent::Parsed(children) => {
            let batch = children.resolve(rules, budget, state, capture, depth + 1)?;
            metadata = batch.metadata;
            ResolvedContent::Nodes(batch.nodes)
        }

        DraftContent::Nodes(children) => {
            let mut resolved = Vec::with_capacity(children.len());

            for child in children {
                resolved.push(resolve_blocks(
                    child,
                    rules,
                    budget,
                    state,
                    capture,
                    depth + 1,
                )?);
            }

            ResolvedContent::Nodes(resolved)
        }
    };

    Ok(ResolvedBlock {
        span: draft.span,
        payload: draft.payload.resolve(content.children()),
        content,
        metadata,
        syntax,
    })
}

fn resolve_inlines(
    drafts: Vec<ResolvedBlock>,
    rules: &CompiledRules,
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
                inline::parse(&source.restore_tabs(), rules, budget, state)?
            }

            ResolvedContent::Nodes(children) => {
                resolve_inlines(children, rules, budget, state, depth + 1, capture)?
            }
        };

        budget.node()?;
        nodes.push(draft.span, draft.payload, children, draft.syntax)?;
    }

    Ok(nodes)
}
