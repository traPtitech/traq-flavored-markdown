use crate::{ExtractionPlugin, RegistrationHandle, Result, plugin::Handler};
use markdown_definitions::handlers::HandlerRegistry;
use std::{any::TypeId, collections::HashMap, sync::Arc};

/// Immutable, reusable handlers. No parser or runtime resources are retained.
pub struct ExtractionPreset<R> {
    inner: Arc<PresetInner<R>>,
}

struct PresetInner<R> {
    builder: ExtractionPresetBuilder<R>,
    handlers: HashMap<TypeId, Handler<R>>,
}

pub struct ExtractionPresetBuilder<R> {
    registry: HandlerRegistry<Handler<R>>,
}

impl<R> ExtractionPresetBuilder<R> {
    pub fn new() -> Self {
        Self::default()
    }

    /// Check the whole plugin before changing the builder.
    pub fn add(&mut self, plugin: &ExtractionPlugin<R>) -> Result<RegistrationHandle> {
        self.registry.add(plugin.handlers()).map_err(Into::into)
    }

    pub fn registration(&self, plugin: &ExtractionPlugin<R>) -> Option<RegistrationHandle> {
        self.registry.registration(plugin.handlers())
    }

    /// Remove the registration independently of later implementation edits.
    pub fn remove(&mut self, handle: &RegistrationHandle) -> Result<&mut Self> {
        self.registry.remove(handle)?;
        Ok(self)
    }

    pub fn build(self) -> Result<ExtractionPreset<R>> {
        let handlers = self.registry.build_owned()?;

        Ok(ExtractionPreset {
            inner: Arc::new(PresetInner {
                builder: self,
                handlers,
            }),
        })
    }
}

impl<R> Clone for ExtractionPreset<R> {
    fn clone(&self) -> Self {
        Self {
            inner: self.inner.clone(),
        }
    }
}

impl<R> Clone for ExtractionPresetBuilder<R> {
    fn clone(&self) -> Self {
        Self {
            registry: self.registry.clone(),
        }
    }
}

impl<R> Default for ExtractionPresetBuilder<R> {
    fn default() -> Self {
        Self {
            registry: HandlerRegistry::default(),
        }
    }
}

impl<R> ExtractionPreset<R> {
    pub(super) fn handler(&self, id: TypeId) -> Option<&Handler<R>> {
        self.inner.handlers.get(&id)
    }

    pub fn to_builder(&self) -> ExtractionPresetBuilder<R> {
        self.inner.builder.clone()
    }
}

impl<R> std::fmt::Debug for ExtractionPresetBuilder<R> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ExtractionPresetBuilder")
            .field("registry", &self.registry)
            .finish()
    }
}

impl<R> std::fmt::Debug for ExtractionPreset<R> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ExtractionPreset")
            .field("registry", &self.inner.builder.registry)
            .finish()
    }
}

// Clones share an immutable implementation with opaque callbacks.
impl<R> PartialEq for ExtractionPreset<R> {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.inner, &other.inner)
    }
}

impl<R> Eq for ExtractionPreset<R> {}

impl<R> std::hash::Hash for ExtractionPreset<R> {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        Arc::as_ptr(&self.inner).hash(state);
    }
}
