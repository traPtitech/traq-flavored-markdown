use super::{
    CompiledRules, DraftContent, DraftNode, Output, ParseError, ParseState, ResolvedBlock, tokenize,
};
use crate::engine::{block::draft::ResolvedContent, inline, output::ParsedNodes};

pub(super) fn resolve_blocks(
    draft: DraftNode,
    rules: &CompiledRules,
    output: &mut Output,
    state: &mut ParseState,
    depth: usize,
) -> Result<ResolvedBlock, ParseError> {
    output.budget.nesting(depth)?;
    let mut metadata = ParseState::default();
    let mut syntax = draft.syntax;

    let content = match draft.content {
        DraftContent::Leaf => ResolvedContent::Leaf,

        DraftContent::Inline(source) => {
            if syntax.is_none() {
                syntax = source.content_syntax(0..source.text().len(), &mut output.budget)?;
            }

            ResolvedContent::Inline(source)
        }

        DraftContent::Blocks(source) => {
            if syntax.is_none() {
                syntax = source.content_syntax(0..source.text().len(), &mut output.budget)?;
            }

            let batch = tokenize(&source, rules, output, state, depth + 1)?;
            metadata = batch.metadata;
            ResolvedContent::Nodes(batch.nodes)
        }

        DraftContent::Parsed(children) => {
            let batch = children.resolve(rules, output, state, depth + 1)?;
            metadata = batch.metadata;
            ResolvedContent::Nodes(batch.nodes)
        }

        DraftContent::Nodes(children) => {
            let mut resolved = Vec::with_capacity(children.len());

            for child in children {
                resolved.push(resolve_blocks(child, rules, output, state, depth + 1)?);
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
    output: &mut Output,
    state: &ParseState,
    depth: usize,
) -> Result<ParsedNodes, ParseError> {
    output.budget.nesting(depth)?;

    let mut nodes = ParsedNodes::default();

    for draft in drafts {
        let children = match draft.content {
            ResolvedContent::Leaf => ParsedNodes::default(),

            ResolvedContent::Inline(source) => {
                inline::parse(&source.restore_tabs(), rules, output, state)?
            }

            ResolvedContent::Nodes(children) => {
                resolve_inlines(children, rules, output, state, depth + 1)?
            }
        };

        output.push(&mut nodes, draft.span, children, |_| {
            Ok((draft.payload, draft.syntax))
        })?;
    }

    Ok(nodes)
}
