use super::{
    Budget, CompiledRules, DraftContent, DraftNode, ParseError, ParseState, ResolvedBlock,
    SyntaxCapture, tokenize,
};
use crate::engine::{block::draft::ResolvedContent, inline, syntax::ParsedNodes};

pub(super) fn resolve_blocks(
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

pub(super) fn resolve_inlines(
    drafts: Vec<ResolvedBlock>,
    rules: &CompiledRules,
    budget: &mut Budget,
    state: &ParseState,
    depth: usize,
    capture: bool,
) -> Result<ParsedNodes, ParseError> {
    budget.nesting(depth)?;

    let mut nodes = ParsedNodes::new(capture);

    for draft in drafts {
        let children = match draft.content {
            ResolvedContent::Leaf => ParsedNodes::new(capture),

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
