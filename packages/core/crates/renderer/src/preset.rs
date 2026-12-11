use crate::{RegistrationHandle, RenderPlugin, Result, plugin::Handler};
use markdown_definitions::handlers::HandlerRegistry;
use std::{any::TypeId, collections::HashMap, sync::Arc};

/// Immutable, reusable handlers. No parser or runtime resources are retained.
#[derive(Clone)]
pub struct RenderPreset {
    inner: Arc<PresetInner>,
}

struct PresetInner {
    builder: RenderPresetBuilder,
    handlers: HashMap<TypeId, Handler>,
}

#[derive(Debug, Clone, Default)]
pub struct RenderPresetBuilder {
    registry: HandlerRegistry<Handler>,
}

impl RenderPresetBuilder {
    pub fn new() -> Self {
        Self::default()
    }

    /// Check the whole plugin before changing the builder.
    pub fn add(&mut self, plugin: &RenderPlugin) -> Result<RegistrationHandle> {
        self.registry.add(plugin.handlers()).map_err(Into::into)
    }

    /// Find a preset's registration by its shared declaration. Snapshot edits do
    /// not change declaration identity or the returned registration handle.
    pub fn registration(&self, plugin: &RenderPlugin) -> Option<RegistrationHandle> {
        self.registry.registration(plugin.handlers())
    }

    /// Remove the registration even after its original implementation was edited.
    pub fn remove(&mut self, handle: &RegistrationHandle) -> Result<&mut Self> {
        self.registry.remove(handle)?;
        Ok(self)
    }

    pub fn build(self) -> Result<RenderPreset> {
        let handlers = self.registry.build_owned()?;

        Ok(RenderPreset {
            inner: Arc::new(PresetInner {
                builder: self,
                handlers,
            }),
        })
    }
}

impl RenderPreset {
    pub(super) fn handler(&self, id: TypeId) -> Option<&Handler> {
        self.inner.handlers.get(&id)
    }

    pub fn to_builder(&self) -> RenderPresetBuilder {
        self.inner.builder.clone()
    }
}

impl std::fmt::Debug for RenderPreset {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RenderPreset")
            .field("registry", &self.inner.builder.registry)
            .finish()
    }
}

// Clones share an immutable implementation with opaque callbacks.
impl PartialEq for RenderPreset {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.inner, &other.inner)
    }
}

impl Eq for RenderPreset {}

impl std::hash::Hash for RenderPreset {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        Arc::as_ptr(&self.inner).hash(state);
    }
}
