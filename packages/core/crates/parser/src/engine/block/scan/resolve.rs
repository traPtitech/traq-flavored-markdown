use super::{ChildBlocks, scan};
use crate::engine::{
    CompiledRules, ParseError, ParsePhase, ParseState,
    block::{
        DraftNode, ResolvedBlock,
        draft::{DraftBody, ResolvedBlocks, ResolvedContent},
    },
    inline,
    output::{Output, ParsedNodes},
    source::SourceView,
};

pub(in crate::engine) fn parse(
    source: &SourceView,
    rules: &CompiledRules,
    output: &mut Output,
    state: &mut ParseState,
) -> Result<ParsedNodes, ParseError> {
    let expanded;
    let source = if source.text().contains('\t') {
        output.budget.spend(source.text().len())?;
        expanded = source.expand_tabs();
        &expanded
    } else {
        source
    };

    let blocks = Resolver {
        rules,
        output,
        state,
    }
    .scan_blocks(source, 0)?;

    // Every accepted definition is now available to inline rules, including forward references.
    resolve_inlines(blocks.nodes, rules, output, state, 0)
}

struct Resolver<'a> {
    rules: &'a CompiledRules,
    output: &'a mut Output,
    state: &'a mut ParseState,
}

impl Resolver<'_> {
    fn scan_blocks(
        &mut self,
        source: &SourceView,
        depth: usize,
    ) -> Result<ResolvedBlocks, ParseError> {
        let blocks = scan(source, self.rules, &mut self.output.budget, depth, &[])?;
        self.resolve_matches(blocks, depth)
    }

    fn resolve_matches(
        &mut self,
        blocks: ChildBlocks,
        depth: usize,
    ) -> Result<ResolvedBlocks, ParseError> {
        let mut nodes = Vec::new();

        for accepted in blocks.matches {
            let block = accepted.block;
            self.output.detach(block.detached_markers)?;

            for commit in block.commits {
                commit(self.state, &mut self.output.budget).map_err(|error| {
                    error.at_rule(
                        ParsePhase::Block,
                        accepted.rule_name.as_deref(),
                        accepted.position,
                    )
                })?;
            }

            if let Some(node) = block.node {
                nodes.push(self.resolve_node(node, depth)?);
            }
        }

        Ok(ResolvedBlocks {
            nodes,
            metadata: blocks.metadata,
        })
    }

    fn resolve_node(
        &mut self,
        draft: DraftNode,
        depth: usize,
    ) -> Result<ResolvedBlock, ParseError> {
        self.output.budget.nesting(depth)?;
        let mut syntax = draft.syntax;

        if syntax.is_none()
            && let DraftBody::Inline(_, source) | DraftBody::Blocks(_, source) = &draft.body
        {
            syntax = source.content_syntax(0..source.text().len(), &mut self.output.budget)?;
        }

        let (payload, content) = match draft.body {
            DraftBody::Leaf(payload) => (payload, ResolvedContent::Leaf),
            DraftBody::Inline(payload, source) => (payload, ResolvedContent::Inline(source)),

            DraftBody::Blocks(payload, source) => {
                let blocks = self.scan_blocks(&source, depth + 1)?;
                (payload, ResolvedContent::Nodes(blocks))
            }

            DraftBody::Projected(payload, children) => {
                let blocks = self.resolve_matches(*children, depth + 1)?;
                (payload, ResolvedContent::Nodes(blocks))
            }

            DraftBody::Nodes(payload, children) => {
                let children = children.into_nodes();
                let mut nodes = Vec::with_capacity(children.len());

                for child in children {
                    nodes.push(self.resolve_node(child, depth + 1)?);
                }

                let payload = payload.resolve(&nodes);
                let blocks = ResolvedBlocks {
                    nodes,
                    metadata: ParseState::default(),
                };
                (payload, ResolvedContent::Nodes(blocks))
            }
        };

        Ok(ResolvedBlock {
            span: draft.span,
            payload,
            content,
            syntax,
        })
    }
}

fn resolve_inlines(
    blocks: Vec<ResolvedBlock>,
    rules: &CompiledRules,
    output: &mut Output,
    state: &ParseState,
    depth: usize,
) -> Result<ParsedNodes, ParseError> {
    output.budget.nesting(depth)?;

    let mut nodes = ParsedNodes::default();

    for block in blocks {
        let children = match block.content {
            ResolvedContent::Leaf => ParsedNodes::default(),

            ResolvedContent::Inline(source) => {
                inline::parse(&source.restore_tabs(), rules, output, state)?
            }

            ResolvedContent::Nodes(children) => {
                resolve_inlines(children.nodes, rules, output, state, depth + 1)?
            }
        };

        output.push(&mut nodes, block.span, children, |_| {
            Ok((block.payload, block.syntax))
        })?;
    }

    Ok(nodes)
}
