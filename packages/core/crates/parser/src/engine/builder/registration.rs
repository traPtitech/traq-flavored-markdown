use super::{
    BuildError, GrammarBuilder, RegisteredPlugin, RegistrationHandle, RuleSlot, SyntaxPlugin,
};

impl GrammarBuilder {
    pub fn add(&mut self, plugin: &SyntaxPlugin) -> Result<RegistrationHandle, BuildError> {
        let handle = RegistrationHandle::new(plugin.declaration());

        // Only a direct registration can promote an already installed provider.
        if let Some(existing) = self
            .registrations
            .iter_mut()
            .find(|entry| entry.implementation.same_declaration(plugin))
        {
            if existing.handle.is_some() || !existing.implementation.same(plugin) {
                return Err(BuildError::Duplicate {
                    element: plugin.description(),
                });
            }

            existing.handle = Some(handle.clone());
            return Ok(handle);
        }

        // Dependency installation only appends, so a failed batch can roll back to two lengths.
        let plugins = self.registrations.len();
        let rules = self.rules.len();

        if let Err(error) = self.install(plugin) {
            self.registrations.truncate(plugins);
            self.rules.truncate(rules);
            return Err(error);
        }

        self.registrations[plugins].handle = Some(handle.clone());
        Ok(handle)
    }

    fn install(&mut self, root: &SyntaxPlugin) -> Result<(), BuildError> {
        let mut pending = vec![root];

        while let Some(plugin) = pending.pop() {
            if let Some(existing) = self
                .plugins()
                .find(|registered| registered.same_declaration(plugin))
            {
                if !existing.same(plugin) {
                    return Err(BuildError::Duplicate {
                        element: plugin.description(),
                    });
                }

                continue;
            }

            let owner = self.registrations.len();
            self.registrations.push(RegisteredPlugin {
                handle: None,
                implementation: plugin.clone(),
            });

            for (local, rule) in plugin.rules().iter().enumerate() {
                if let Some((owner, name)) = rule.key() {
                    if owner.is_empty() || name.is_empty() {
                        return Err(BuildError::Missing {
                            element: "rule ID component".into(),
                        });
                    }

                    if self.registered_rules().any(|registered| {
                        registered.phase() == rule.phase() && registered.key() == rule.key()
                    }) {
                        return Err(BuildError::DuplicateName {
                            scope: format!("{owner} / {}", rule.phase()),
                            name: name.into(),
                        });
                    }
                }

                if self
                    .registered_rules()
                    .any(|registered| registered.same(rule))
                {
                    return Err(BuildError::Duplicate {
                        element: rule.description(),
                    });
                }

                self.rules.push(RuleSlot {
                    plugin: owner,
                    local,
                });
            }

            pending.extend(plugin.requirements().iter().rev());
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

        self.retain_reachable();
        Ok(self)
    }

    fn retain_reachable(&mut self) {
        let mut retained = std::collections::HashSet::new();
        let mut pending: Vec<_> = self
            .registrations
            .iter()
            .filter(|entry| entry.handle.is_some())
            .map(|entry| &entry.implementation)
            .collect();

        while let Some(plugin) = pending.pop() {
            if retained.insert(plugin.declaration().clone()) {
                pending.extend(plugin.requirements());
            }
        }

        let plugins = retain_indexed(&mut self.registrations, |entry| {
            retained.contains(entry.implementation.declaration())
        });

        let positions = retain_indexed(&mut self.rules, |slot| {
            let Some(owner) = plugins[slot.plugin] else {
                return false;
            };

            slot.plugin = owner;
            true
        });

        self.remap_precedence(&positions);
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

fn retain_indexed<T>(
    items: &mut Vec<T>,
    mut keep: impl FnMut(&mut T) -> bool,
) -> Vec<Option<usize>> {
    let mut positions = Vec::with_capacity(items.len());
    let mut next = 0;

    items.retain_mut(|item| {
        let retained = keep(item);
        positions.push(retained.then_some(next));
        next += usize::from(retained);
        retained
    });

    positions
}
