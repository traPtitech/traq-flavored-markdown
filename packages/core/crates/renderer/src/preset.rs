use crate::{RegistrationHandle, RenderPlugin, Result, plugin::Handler};
use markdown_definitions::handlers::HandlerRegistry;
use std::{any::TypeId, collections::HashMap, sync::Arc};

/// Immutable, reusable handlers. No parser or runtime resources are retained.
#[derive(Clone)]
pub struct RenderPreset {
    builder: Arc<RenderPresetBuilder>,
    pub(crate) handlers: Arc<HashMap<TypeId, Handler>>,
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
        self.registry.add(&plugin.handlers).map_err(Into::into)
    }

    /// Find a preset's registration by its shared declaration. Snapshot edits do
    /// not change declaration identity or the returned registration handle.
    pub fn registration(&self, plugin: &RenderPlugin) -> Option<RegistrationHandle> {
        self.registry.registration(&plugin.handlers)
    }

    /// Remove the registration even after its original implementation was edited.
    pub fn remove(&mut self, handle: &RegistrationHandle) -> Result<&mut Self> {
        self.registry.remove(handle)?;
        Ok(self)
    }

    pub fn build(self) -> Result<RenderPreset> {
        Ok(RenderPreset {
            handlers: self.registry.build()?,
            builder: Arc::new(self),
        })
    }
}

impl RenderPreset {
    pub fn to_builder(&self) -> RenderPresetBuilder {
        self.builder.as_ref().clone()
    }
}

impl std::fmt::Debug for RenderPreset {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RenderPreset")
            .field("registry", &self.builder.registry)
            .finish()
    }
}

// Clones share an immutable implementation with opaque callbacks.
impl PartialEq for RenderPreset {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.handlers, &other.handlers)
    }
}

impl Eq for RenderPreset {}

impl std::hash::Hash for RenderPreset {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        Arc::as_ptr(&self.handlers).hash(state);
    }
}
