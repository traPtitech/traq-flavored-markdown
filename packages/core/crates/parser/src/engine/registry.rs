use super::{
    GrammarBuilder, SyntaxPlugin,
    block::BlockRule,
    inline::{InlineRule, TextRule},
};

/// Immutable compiled grammar. Its composition can be edited through a new builder.
#[derive(Clone)]
pub struct Grammar {
    pub(crate) data: std::sync::Arc<Compilation>,
}

pub(crate) struct Compilation {
    pub(crate) definition: GrammarBuilder,
    pub(crate) inline: Vec<InlineRule>,
    pub(crate) block: Vec<BlockRule>,
    pub(crate) text: Vec<TextRule>,
    pub(crate) block_policy: Option<std::sync::Arc<dyn super::block::BlockPolicy>>,
    pub(crate) make_text: super::plugin::TextFactory,
    pub(crate) dispatch: [Vec<usize>; 256],
}

impl Grammar {
    pub fn to_builder(&self) -> GrammarBuilder {
        self.data.definition.clone()
    }

    pub fn plugins(&self) -> impl ExactSizeIterator<Item = &SyntaxPlugin> + Clone {
        self.data.definition.plugins()
    }

    pub fn describe(&self) -> String {
        self.data.definition.describe()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum BuildError {
    Duplicate { element: String },
    Missing { element: String },
    DuplicateName { scope: String, name: String },
}

impl BuildError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Duplicate { .. } => "duplicate_registration",
            Self::Missing { .. } => "missing_registration",
            Self::DuplicateName { .. } => "duplicate_name",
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
