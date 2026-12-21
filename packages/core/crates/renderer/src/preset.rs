use crate::{RegistrationHandle, RenderPlugin, Result, plugin::Handler};
use markdown_definitions::handlers::{CompiledHandlers, HandlerRegistry};
use std::any::TypeId;

/// Immutable, reusable handlers. No parser or runtime resources are retained.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct RenderPreset {
    handlers: CompiledHandlers<Handler>,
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
        Ok(RenderPreset {
            handlers: self.registry.compile()?,
        })
    }
}

impl RenderPreset {
    pub(super) fn handler(&self, id: TypeId) -> Option<&Handler> {
        self.handlers.handler(id)
    }

    pub fn to_builder(&self) -> RenderPresetBuilder {
        RenderPresetBuilder {
            registry: self.handlers.to_builder(),
        }
    }
}
