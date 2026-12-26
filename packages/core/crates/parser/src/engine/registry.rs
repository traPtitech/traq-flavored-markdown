use super::{
    Contribution, GrammarBuilder, RuleId, SyntaxPlugin,
    block::{BlockDefinition, BlockRule},
    inline::{InlineRule, TextRule},
};

/// Immutable compiled grammar. Its composition can be edited through a new builder.
#[derive(Clone)]
pub struct Grammar {
    data: std::sync::Arc<Compilation>,
}

struct Compilation {
    definition: GrammarBuilder,
    order: Vec<usize>,
    inline: Vec<InlineRule>,
    block: Vec<BlockRule>,
    block_ids: std::collections::HashSet<RuleId<BlockDefinition>>,
    text: Vec<TextRule>,
    block_policy: Option<std::sync::Arc<dyn super::block::BlockPolicy>>,
    text_factory: super::plugin::TextFactory,
    dispatch: [Vec<usize>; 256],
}

impl Grammar {
    pub(super) fn compile(definition: GrammarBuilder) -> Result<Self, BuildError> {
        let resolved = definition.resolve()?;
        let block_policy = definition
            .plugins()
            .find_map(|plugin| plugin.sequence_policy())
            .cloned();

        let mut inline = Vec::new();
        let mut block = Vec::new();
        let mut text = Vec::new();

        for (_, rule) in resolved.rules() {
            match rule {
                Contribution::Inline(rule) => inline.push(rule.clone()),
                Contribution::Block(rule) => block.push(rule.clone()),
                Contribution::Text(rule) => text.push(rule.clone()),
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

        Ok(Self {
            data: std::sync::Arc::new(Compilation {
                order: resolved.order,
                text_factory: resolved.text_factory,
                definition,
                inline,
                block_ids: block.iter().filter_map(BlockRule::id).collect(),
                block,
                text,
                block_policy,
                dispatch,
            }),
        })
    }

    pub(super) fn inline_rules(&self) -> &[InlineRule] {
        &self.data.inline
    }

    pub(super) fn block_rules(&self) -> &[BlockRule] {
        &self.data.block
    }

    pub(super) fn has_block_rule(&self, id: RuleId<BlockDefinition>) -> bool {
        self.data.block_ids.contains(&id)
    }

    pub(super) fn text_rules(&self) -> &[TextRule] {
        &self.data.text
    }

    pub(super) fn text_factory(&self) -> &super::plugin::TextFactory {
        &self.data.text_factory
    }

    pub(super) fn block_policy(&self) -> Option<&dyn super::block::BlockPolicy> {
        self.data.block_policy.as_deref()
    }

    pub(super) fn inline_candidates(&self, byte: u8) -> &[usize] {
        &self.data.dispatch[byte as usize]
    }

    pub fn to_builder(&self) -> GrammarBuilder {
        self.data.definition.clone()
    }

    pub fn plugins(&self) -> impl ExactSizeIterator<Item = &SyntaxPlugin> + Clone {
        self.data.definition.plugins()
    }

    pub fn rules(&self) -> impl ExactSizeIterator<Item = (&SyntaxPlugin, &Contribution)> {
        self.data.definition.ordered_rules(&self.data.order)
    }

    pub fn describe(&self) -> String {
        self.data.definition.describe_order(&self.data.order)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum BuildError {
    Duplicate { element: String },
    Missing { element: String },
    DuplicateName { scope: String, name: String },
    PrecedenceCycle { phase: super::ParsePhase },
}

impl BuildError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Duplicate { .. } => "duplicate_registration",
            Self::Missing { .. } => "missing_registration",
            Self::DuplicateName { .. } => "duplicate_name",
            Self::PrecedenceCycle { .. } => "cyclic_precedence",
        }
    }
}

impl std::fmt::Debug for Grammar {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Grammar")
            .field("composition", &self.describe())
            .finish()
    }
}

impl std::fmt::Display for BuildError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Duplicate { element } => write!(f, "duplicate registration: {element}"),
            Self::Missing { element } => write!(f, "missing registration: {element}"),

            Self::PrecedenceCycle { phase } => {
                write!(f, "cyclic {} rule precedence", phase.as_str())
            }
            Self::DuplicateName { scope, name } => {
                write!(f, "duplicate name {name:?} in {scope}")
            }
        }
    }
}

impl std::error::Error for BuildError {}

// Compiled callbacks are opaque. Cloned grammars share the same compilation.
impl PartialEq for Grammar {
    fn eq(&self, other: &Self) -> bool {
        std::sync::Arc::ptr_eq(&self.data, &other.data)
    }
}

impl Eq for Grammar {}

impl std::hash::Hash for Grammar {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        std::sync::Arc::as_ptr(&self.data).hash(state);
    }
}
