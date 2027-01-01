use super::{
    ParsePhase,
    block::BlockDefinition,
    inline::{InlineDefinition, TextDefinition},
};
use std::marker::PhantomData;
use std::sync::Arc;

pub trait RulePhase {
    const PHASE: ParsePhase;
}

impl RulePhase for BlockDefinition {
    const PHASE: ParsePhase = ParsePhase::Block;
}

impl RulePhase for InlineDefinition {
    const PHASE: ParsePhase = ParsePhase::Inline;
}

impl RulePhase for TextDefinition {
    const PHASE: ParsePhase = ParsePhase::Text;
}

/// Public rule address, independent of the implementation snapshot.
pub struct RuleId<Phase> {
    pub plugin: &'static str,
    pub name: &'static str,
    phase: PhantomData<fn() -> Phase>,
}

impl<Phase> RuleId<Phase> {
    pub const fn new(plugin: &'static str, name: &'static str) -> Self {
        Self {
            plugin,
            name,
            phase: PhantomData,
        }
    }
}

impl<P: RulePhase> RuleId<P> {
    pub const fn key(self) -> RuleKey {
        RuleKey {
            phase: P::PHASE,
            plugin: self.plugin,
            name: self.name,
        }
    }
}

/// A public rule address for collections spanning multiple phases.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct RuleKey {
    pub phase: ParsePhase,
    pub plugin: &'static str,
    pub name: &'static str,
}

impl RuleKey {
    pub fn is_valid(self) -> bool {
        !self.plugin.is_empty() && !self.name.is_empty() && !self.name.contains('/')
    }
}

impl std::fmt::Display for RuleKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} rule {}/{}", self.phase, self.plugin, self.name)
    }
}

impl<Phase> Copy for RuleId<Phase> {}

impl<Phase> Clone for RuleId<Phase> {
    fn clone(&self) -> Self {
        *self
    }
}

impl<Phase> PartialEq for RuleId<Phase> {
    fn eq(&self, other: &Self) -> bool {
        self.plugin == other.plugin && self.name == other.name
    }
}

impl<Phase> Eq for RuleId<Phase> {}

impl<Phase> std::hash::Hash for RuleId<Phase> {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        (self.plugin, self.name).hash(state);
    }
}

impl<Phase> std::fmt::Debug for RuleId<Phase> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RuleId")
            .field("plugin", &self.plugin)
            .field("name", &self.name)
            .finish()
    }
}

/// A typed, shareable rule. Labels describe rules; they never identify them.
#[derive(Clone)]
pub struct Rule<T: Clone> {
    implementation: Arc<T>,
    label: Option<Arc<str>>,
    id: Option<RuleId<T>>,
}

impl<T: Clone> Rule<T> {
    pub(crate) fn from(implementation: T) -> Self {
        Self {
            implementation: Arc::new(implementation),
            label: None,
            id: None,
        }
    }

    pub(crate) fn implementation(&self) -> &T {
        &self.implementation
    }

    pub(crate) fn implementation_mut(&mut self) -> &mut T {
        Arc::make_mut(&mut self.implementation)
    }

    #[must_use]
    pub fn named(mut self, name: impl Into<String>) -> Self {
        self.label = Some(Arc::from(name.into()));
        self
    }

    pub fn name(&self) -> Option<&str> {
        self.label.as_deref().or_else(|| self.id.map(|id| id.name))
    }

    #[must_use]
    pub fn identified_by(mut self, id: RuleId<T>) -> Self {
        self.id = Some(id);
        self
    }

    pub fn id(&self) -> Option<RuleId<T>> {
        self.id
    }

    pub(crate) fn same(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.implementation, &other.implementation)
    }
}
