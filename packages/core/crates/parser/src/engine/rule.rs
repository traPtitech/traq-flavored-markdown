use std::sync::Arc;

/// A typed, shareable rule. Labels describe rules; they never identify them.
#[derive(Clone)]
pub struct Rule<T: Clone> {
    implementation: Arc<T>,
    label: Option<String>,
}

impl<T: Clone> Rule<T> {
    pub(super) fn from(implementation: T) -> Self {
        Self {
            implementation: Arc::new(implementation),
            label: None,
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
        self.label.as_deref()
    }

    pub(super) fn same(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.implementation, &other.implementation)
    }

    pub(super) fn description(&self) -> String {
        self.name().unwrap_or("<anonymous rule>").into()
    }
}
