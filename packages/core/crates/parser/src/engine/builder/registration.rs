use super::{BuildError, GrammarBuilder, RegisteredPlugin, RegistrationHandle, SyntaxPlugin};

impl GrammarBuilder {
    pub fn add(&mut self, plugin: &SyntaxPlugin) -> Result<RegistrationHandle, BuildError> {
        let handle = RegistrationHandle::new(plugin.declaration());

        if plugin.requirements().is_empty() {
            self.register(plugin, Some(handle.clone()))?;
        } else {
            // Installing a feature and all its providers is one atomic change.
            let mut next = self.clone();
            next.register(plugin, Some(handle.clone()))?;
            *self = next;
        }

        Ok(handle)
    }

    fn register(
        &mut self,
        plugin: &SyntaxPlugin,
        handle: Option<RegistrationHandle>,
    ) -> Result<(), BuildError> {
        if let Some(existing) = self
            .registrations
            .iter_mut()
            .find(|entry| entry.implementation.same_declaration(plugin))
        {
            if !existing.implementation.same(plugin)
                || (handle.is_some() && existing.handle.is_some())
            {
                return Err(BuildError::Duplicate {
                    element: plugin.description(),
                });
            }

            if handle.is_some() {
                existing.handle = handle;
            }

            return Ok(());
        }

        let mut pending = self.rules.iter().map(|(_, r)| r).collect::<Vec<_>>();

        for rule in plugin.rules() {
            if let Some((owner, name)) = rule.key() {
                if owner.is_empty() || name.is_empty() {
                    return Err(BuildError::Missing {
                        element: "rule ID component".into(),
                    });
                }

                if pending.iter().any(|registered| {
                    registered.phase() == rule.phase() && registered.key() == rule.key()
                }) {
                    return Err(BuildError::DuplicateName {
                        scope: format!("{owner} / {}", rule.phase()),
                        name: name.into(),
                    });
                }
            }

            if pending.iter().any(|r| r.same(rule)) {
                return Err(BuildError::Duplicate {
                    element: rule.description(),
                });
            }

            pending.push(rule);
        }

        self.registrations.push(RegisteredPlugin {
            handle,
            implementation: plugin.clone(),
        });

        self.rules.extend(
            plugin
                .rules()
                .iter()
                .cloned()
                .map(|rule| (plugin.clone(), rule)),
        );

        for provider in plugin.requirements() {
            self.register(provider, None)?;
        }

        Ok(())
    }

    pub fn registration(&self, plugin: &SyntaxPlugin) -> Option<RegistrationHandle> {
        self.registrations
            .iter()
            .find(|existing| existing.implementation.declaration() == plugin.declaration())
            .and_then(|entry| entry.handle.clone())
    }

    pub fn remove(&mut self, handle: &RegistrationHandle) -> Result<&mut Self, BuildError> {
        let index = self
            .registrations
            .iter()
            .position(|existing| existing.handle.as_ref() == Some(handle))
            .ok_or_else(|| BuildError::Missing {
                element: handle.plugin().name().into(),
            })?;

        self.registrations[index].handle = None;

        while let Some(unused) = self.registrations.iter().position(|entry| {
            entry.handle.is_none()
                && !self.plugins().any(|plugin| {
                    plugin
                        .requirements()
                        .iter()
                        .any(|required| required.same(&entry.implementation))
                })
        }) {
            self.unregister(unused);
        }

        Ok(self)
    }

    fn unregister(&mut self, index: usize) {
        let plugin = self.registrations.remove(index).implementation;
        self.rules.retain(|(owner, _)| !owner.same(&plugin));
        self.precedence.retain(|(rule, anchor)| {
            !plugin
                .rules()
                .iter()
                .any(|removed| removed.same(rule) || removed.same(anchor))
        });
    }

    pub fn remove_plugin(&mut self, plugin: &SyntaxPlugin) -> Result<&mut Self, BuildError> {
        let handle = self
            .registration(plugin)
            .ok_or_else(|| BuildError::Missing {
                element: plugin.description(),
            })?;

        self.remove(&handle)
    }
}
