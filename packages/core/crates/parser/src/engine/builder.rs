use super::{BuildError, Contribution, Grammar, SyntaxPlugin, rule::Rule};
use markdown_definitions::RegistrationHandle;

#[derive(Clone, Default)]
pub struct GrammarBuilder {
    registrations: Vec<RegisteredPlugin>,
    rules: Vec<(SyntaxPlugin, Contribution)>,
}

#[derive(Clone)]
struct RegisteredPlugin {
    handle: RegistrationHandle,
    implementation: SyntaxPlugin,
}

impl std::fmt::Debug for GrammarBuilder {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("GrammarBuilder")
            .field("composition", &self.describe())
            .finish()
    }
}

impl GrammarBuilder {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add(&mut self, plugin: &SyntaxPlugin) -> Result<RegistrationHandle, BuildError> {
        if self
            .plugins()
            .any(|p| p.declaration() == plugin.declaration())
        {
            return Err(BuildError::Duplicate {
                element: plugin.description(),
            });
        }

        let mut pending = self.rules.iter().map(|(_, r)| r).collect::<Vec<_>>();

        for rule in plugin.rules() {
            if pending.iter().any(|r| r.same(rule)) {
                return Err(BuildError::Duplicate {
                    element: rule.description(),
                });
            }

            pending.push(rule);
        }

        let handle = RegistrationHandle::new(plugin.declaration());

        self.registrations.push(RegisteredPlugin {
            handle: handle.clone(),
            implementation: plugin.clone(),
        });

        self.rules.extend(
            plugin
                .rules()
                .iter()
                .cloned()
                .map(|rule| (plugin.clone(), rule)),
        );

        Ok(handle)
    }

    pub fn registration(&self, plugin: &SyntaxPlugin) -> Option<RegistrationHandle> {
        self.registrations
            .iter()
            .find(|existing| existing.implementation.declaration() == plugin.declaration())
            .map(|entry| entry.handle.clone())
    }

    pub fn remove(&mut self, handle: &RegistrationHandle) -> Result<&mut Self, BuildError> {
        let index = self
            .registrations
            .iter()
            .position(|existing| &existing.handle == handle)
            .ok_or_else(|| BuildError::Missing {
                element: handle.plugin().name().into(),
            })?;

        let plugin = self.registrations.remove(index).implementation;
        self.rules.retain(|(owner, _)| !owner.same(&plugin));

        Ok(self)
    }

    /// Order two rules in the same phase. Other phases are a compile-time error.
    /// ```compile_fail,E0308
    /// use markdown_parser::{GrammarBuilder, rules::{inline::InlineRule, block::BlockRule}};
    /// let mut builder = GrammarBuilder::new();
    /// let inline = InlineRule::new(b"x", |_, _| Ok(None));
    /// let block = BlockRule::new(|_, _| Ok(None));
    /// builder.before(&inline, &block);
    /// ```
    pub fn before<T: Clone>(
        &mut self,
        rule: &Rule<T>,
        anchor: &Rule<T>,
    ) -> Result<&mut Self, BuildError>
    where
        for<'a> Contribution: From<&'a Rule<T>>,
    {
        let (rule, anchor) = (Contribution::from(rule), Contribution::from(anchor));

        let from = self
            .rules
            .iter()
            .position(|(_, r)| r.same(&rule))
            .ok_or_else(|| BuildError::Missing {
                element: rule.description(),
            })?;

        let to = self
            .rules
            .iter()
            .position(|(_, r)| r.same(&anchor))
            .ok_or_else(|| BuildError::Missing {
                element: anchor.description(),
            })?;

        if from != to {
            let entry = self.rules.remove(from);

            self.rules
                .insert(if from < to { to - 1 } else { to }, entry);
        }

        Ok(self)
    }

    pub fn plugins(&self) -> impl ExactSizeIterator<Item = &SyntaxPlugin> + Clone {
        self.registrations.iter().map(|entry| &entry.implementation)
    }

    pub fn rules(&self) -> impl Iterator<Item = &Contribution> {
        self.rules.iter().map(|(_, rule)| rule)
    }

    pub fn validate_definition(&self) -> Result<(), BuildError> {
        self.validate().map(|_| ())
    }

    /// Install an exact order for registered rules. Validation is atomic and
    /// rejects omissions, duplicates, and rules from other implementation snapshots.
    pub fn reorder(&mut self, order: &[Contribution]) -> Result<&mut Self, BuildError> {
        if order.len() != self.rules.len() {
            return Err(BuildError::Missing {
                element: "complete registered rule order".into(),
            });
        }

        let mut indices = Vec::with_capacity(order.len());

        for rule in order {
            let index = self
                .rules
                .iter()
                .position(|(_, existing)| existing.same(rule))
                .ok_or_else(|| BuildError::Missing {
                    element: rule.description(),
                })?;
            if indices.contains(&index) {
                return Err(BuildError::Duplicate {
                    element: rule.description(),
                });
            }

            indices.push(index);
        }

        self.rules = indices
            .into_iter()
            .map(|index| self.rules[index].clone())
            .collect();

        Ok(self)
    }

    pub fn describe(&self) -> String {
        let mut lines = vec![];

        for plugin in self.plugins() {
            lines.push(format!("plugin: {}", plugin.description()));

            if plugin.has_text_provider() {
                lines.push(format!("text provider: {}", plugin.description()));
            }
        }

        for phase in super::ParsePhase::ALL {
            for (plugin, rule) in &self.rules {
                if rule.phase() == phase {
                    lines.push(format!(
                        "{}: {}/{}",
                        phase.as_str(),
                        plugin.description(),
                        rule.description()
                    ));
                }
            }
        }

        lines.join("\n")
    }

    pub(crate) fn validate(&self) -> Result<super::plugin::TextFactory, BuildError> {
        super::names::validate(self.plugins())?;

        let mut providers = self.plugins().filter_map(|p| p.text_factory());

        let make_text = providers
            .next()
            .ok_or_else(|| BuildError::Missing {
                element: "text provider".into(),
            })?
            .clone();

        if providers.next().is_some() {
            return Err(BuildError::Duplicate {
                element: "text provider".into(),
            });
        }

        if self
            .plugins()
            .map(|plugin| usize::from(plugin.has_block_policy()))
            .sum::<usize>()
            > 1
        {
            return Err(BuildError::Duplicate {
                element: "block sequence policy".into(),
            });
        }

        Ok(make_text)
    }

    pub fn build(self) -> Result<Grammar, BuildError> {
        let make_text = self.validate()?;

        let block_policy = self
            .plugins()
            .find_map(|plugin| plugin.sequence_policy())
            .cloned();

        Ok(Grammar::compile(self, make_text, block_policy))
    }
}
