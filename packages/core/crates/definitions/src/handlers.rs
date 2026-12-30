//! Shared snapshot and registration rules; handler execution belongs to consumers.
use crate::{
    PluginDeclaration, RegistrationError, RegistrationErrorKind as ErrorKind, RegistrationHandle,
    validate_names,
};
use std::{any::TypeId, collections::HashMap, sync::Arc};

pub struct Handlers<H> {
    declaration: PluginDeclaration,
    entries: Arc<HashMap<TypeId, Entry<H>>>,
}

#[derive(Clone)]
struct Entry<H> {
    handler: H,
    type_name: &'static str,
}

impl<H> Clone for Handlers<H> {
    fn clone(&self) -> Self {
        Self {
            declaration: self.declaration.clone(),
            entries: self.entries.clone(),
        }
    }
}

impl<H: Clone> Handlers<H> {
    pub fn new(declaration: &PluginDeclaration) -> Self {
        Self {
            declaration: declaration.clone(),
            entries: Arc::default(),
        }
    }

    pub fn on<T: 'static>(&mut self, handler: H) -> Result<(), RegistrationError> {
        let id = TypeId::of::<T>();

        if self.entries.contains_key(&id) {
            return Err(self.registration_error::<T>(ErrorKind::DuplicateHandler));
        }

        Arc::make_mut(&mut self.entries).insert(
            id,
            Entry {
                handler,
                type_name: std::any::type_name::<T>(),
            },
        );
        Ok(())
    }

    pub fn replace<T: 'static>(&mut self, handler: H) -> Result<(), RegistrationError> {
        self.update::<T>(|current| *current = handler)
    }

    /// Check membership before forking the snapshot.
    pub fn update<T: 'static>(
        &mut self,
        change: impl FnOnce(&mut H),
    ) -> Result<(), RegistrationError> {
        let id = TypeId::of::<T>();

        if !self.entries.contains_key(&id) {
            return Err(self.registration_error::<T>(ErrorKind::MissingHandler));
        }

        let entry = Arc::make_mut(&mut self.entries)
            .get_mut(&id)
            .expect("checked handler");
        change(&mut entry.handler);
        Ok(())
    }

    fn registration_error<T: 'static>(&self, kind: ErrorKind) -> RegistrationError {
        RegistrationError::new(kind, &self.declaration, Some(std::any::type_name::<T>()))
    }
}

pub struct HandlerRegistry<H> {
    plugins: Vec<(RegistrationHandle, Handlers<H>)>,
}

impl<H> Clone for HandlerRegistry<H> {
    fn clone(&self) -> Self {
        Self {
            plugins: self.plugins.clone(),
        }
    }
}

impl<H> Default for HandlerRegistry<H> {
    fn default() -> Self {
        Self {
            plugins: Vec::new(),
        }
    }
}

impl<H: Clone> HandlerRegistry<H> {
    pub fn registration(&self, plugin: &Handlers<H>) -> Option<RegistrationHandle> {
        self.plugins
            .iter()
            .find(|(_, existing)| existing.declaration == plugin.declaration)
            .map(|(handle, _)| handle.clone())
    }

    /// Reject conflicts before registering any part of a snapshot.
    pub fn add(&mut self, plugin: &Handlers<H>) -> Result<RegistrationHandle, RegistrationError> {
        for (_, existing) in &self.plugins {
            if existing.declaration == plugin.declaration {
                return Err(RegistrationError::new(
                    ErrorKind::DuplicatePlugin,
                    &plugin.declaration,
                    None,
                ));
            }

            if let Some((_, entry)) = plugin
                .entries
                .iter()
                .find(|(id, _)| existing.entries.contains_key(id))
            {
                return Err(RegistrationError::new(
                    ErrorKind::DuplicateHandler,
                    &plugin.declaration,
                    Some(entry.type_name),
                ));
            }
        }

        let handle = RegistrationHandle::new(&plugin.declaration);
        self.plugins.push((handle.clone(), plugin.clone()));
        Ok(handle)
    }

    pub fn remove(&mut self, handle: &RegistrationHandle) -> Result<(), RegistrationError> {
        let index = self
            .plugins
            .iter()
            .position(|(existing, _)| existing == handle)
            .ok_or_else(|| {
                RegistrationError::new(ErrorKind::MissingPlugin, handle.plugin(), None)
            })?;

        self.plugins.remove(index);
        Ok(())
    }

    pub fn build(&self) -> Result<Arc<HashMap<TypeId, H>>, RegistrationError> {
        self.build_owned().map(Arc::new)
    }

    pub fn compile(self) -> Result<CompiledHandlers<H>, RegistrationError> {
        let handlers = self.build_owned()?;

        Ok(CompiledHandlers(Arc::new(Compilation {
            registry: self,
            handlers,
        })))
    }

    fn build_owned(&self) -> Result<HashMap<TypeId, H>, RegistrationError> {
        validate_names(self.plugins.iter().map(|(_, plugin)| &plugin.declaration)).map_err(
            |error| RegistrationError {
                kind: ErrorKind::DuplicateName,
                plugin: error.name,
                payload_type: None,
                scope: Some(error.scope),
            },
        )?;

        Ok(self
            .plugins
            .iter()
            .flat_map(|(_, plugin)| {
                plugin
                    .entries
                    .iter()
                    .map(|(id, entry)| (*id, entry.handler.clone()))
            })
            .collect())
    }
}

impl<H> std::fmt::Debug for HandlerRegistry<H> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let plugins: Vec<_> = self
            .plugins
            .iter()
            .map(|(_, plugin)| plugin.declaration.name())
            .collect();
        f.debug_struct("HandlerRegistry")
            .field("plugins", &plugins)
            .finish()
    }
}

/// A shared immutable dispatch table and the registrations that produced it.
pub struct CompiledHandlers<H>(Arc<Compilation<H>>);

struct Compilation<H> {
    registry: HandlerRegistry<H>,
    handlers: HashMap<TypeId, H>,
}

impl<H> CompiledHandlers<H> {
    pub fn handler(&self, id: TypeId) -> Option<&H> {
        self.0.handlers.get(&id)
    }

    pub fn to_builder(&self) -> HandlerRegistry<H> {
        self.0.registry.clone()
    }
}

impl<H> Clone for CompiledHandlers<H> {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

impl<H> std::fmt::Debug for CompiledHandlers<H> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.0.registry.fmt(f)
    }
}

// Callbacks are opaque. Clones share the same compiled table.
impl<H> PartialEq for CompiledHandlers<H> {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
}

impl<H> Eq for CompiledHandlers<H> {}

impl<H> std::hash::Hash for CompiledHandlers<H> {
    fn hash<S: std::hash::Hasher>(&self, state: &mut S) {
        Arc::as_ptr(&self.0).hash(state);
    }
}
