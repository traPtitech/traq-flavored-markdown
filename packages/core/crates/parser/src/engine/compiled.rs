use super::{
    ResolvedRules, RuleId, SyntaxRule,
    block::{BlockDefinition, BlockPolicy, BlockRule},
    inline::{InlineDefinition, InlineRule, TextRule},
    plugin::TextFactory,
};
use std::collections::HashSet;
use std::sync::Arc;

/// Execution tables shared by parsers built from the same resolved rules.
#[derive(Clone)]
pub struct CompiledRules {
    tables: Arc<RuleTables>,
}

struct RuleTables {
    inline: Vec<InlineRule>,
    inline_ids: HashSet<RuleId<InlineDefinition>>,
    block: Vec<BlockRule>,
    block_ids: HashSet<RuleId<BlockDefinition>>,
    text: Vec<TextRule>,
    block_policy: Option<Arc<dyn BlockPolicy>>,
    text_factory: TextFactory,
    dispatch: [Vec<usize>; 256],
}

impl CompiledRules {
    pub(super) fn new(resolved: ResolvedRules<'_>) -> Self {
        let block_policy = resolved
            .plugins()
            .find_map(|plugin| plugin.sequence_policy())
            .cloned();

        let mut inline = Vec::new();
        let mut block = Vec::new();
        let mut text = Vec::new();

        for (_, rule) in resolved.rules() {
            match rule {
                SyntaxRule::Inline(rule) => inline.push(rule.clone()),
                SyntaxRule::Block(rule) => block.push(rule.clone()),
                SyntaxRule::Text(rule) => text.push(rule.clone()),
            }
        }

        let mut dispatch = std::array::from_fn(|_| Vec::new());

        for (index, rule) in inline.iter().enumerate() {
            let markers = rule.markers();

            for (byte, candidates) in dispatch.iter_mut().enumerate() {
                if markers.is_empty() || markers.contains(&(byte as u8)) {
                    candidates.push(index);
                }
            }
        }

        Self {
            tables: Arc::new(RuleTables {
                text_factory: resolved.text_factory,
                inline_ids: inline.iter().filter_map(InlineRule::id).collect(),
                inline,
                block_ids: block.iter().filter_map(BlockRule::id).collect(),
                block,
                text,
                block_policy,
                dispatch,
            }),
        }
    }

    pub(super) fn inline_rules(&self) -> &[InlineRule] {
        &self.tables.inline
    }

    pub(super) fn block_rules(&self) -> &[BlockRule] {
        &self.tables.block
    }

    pub(super) fn has_inline_rule(&self, id: RuleId<InlineDefinition>) -> bool {
        self.tables.inline_ids.contains(&id)
    }

    pub(super) fn has_block_rule(&self, id: RuleId<BlockDefinition>) -> bool {
        self.tables.block_ids.contains(&id)
    }

    pub(super) fn text_rules(&self) -> &[TextRule] {
        &self.tables.text
    }

    pub(super) fn text_factory(&self) -> &TextFactory {
        &self.tables.text_factory
    }

    pub(super) fn block_policy(&self) -> Option<&dyn BlockPolicy> {
        self.tables.block_policy.as_deref()
    }

    pub(super) fn inline_candidates(&self, byte: u8) -> &[usize] {
        &self.tables.dispatch[byte as usize]
    }
}

impl std::fmt::Debug for CompiledRules {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CompiledRules")
            .field("block", &self.tables.block.len())
            .field("inline", &self.tables.inline.len())
            .field("text", &self.tables.text.len())
            .finish_non_exhaustive()
    }
}

// Compiled callbacks are opaque. Identity follows the shared execution tables.
impl PartialEq for CompiledRules {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.tables, &other.tables)
    }
}

impl Eq for CompiledRules {}

impl std::hash::Hash for CompiledRules {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        Arc::as_ptr(&self.tables).hash(state);
    }
}
