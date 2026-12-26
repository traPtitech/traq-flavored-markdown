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

    pub(super) fn key(self) -> (&'static str, &'static str) {
        (self.plugin, self.name)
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
        self.key() == other.key()
    }
}

impl<Phase> Eq for RuleId<Phase> {}

impl<Phase> std::hash::Hash for RuleId<Phase> {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        self.key().hash(state);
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
    label: Option<String>,
    id: Option<RuleId<T>>,
}

impl<T: Clone> Rule<T> {
    pub(super) fn from(implementation: T) -> Self {
        Self {
            implementation: Arc::new(implementation),
            label: None,
            id: None,
        }
    }

    pub(super) fn implementation(&self) -> &T {
        &self.implementation
    }

    pub(super) fn implementation_mut(&mut self) -> &mut T {
        Arc::make_mut(&mut self.implementation)
    }

    #[must_use]
    pub fn named(mut self, name: impl Into<String>) -> Self {
        self.label = Some(name.into());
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

    pub(super) fn same(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.implementation, &other.implementation)
    }

    pub(super) fn description(&self) -> String {
        self.name().unwrap_or("<anonymous rule>").into()
    }
}
