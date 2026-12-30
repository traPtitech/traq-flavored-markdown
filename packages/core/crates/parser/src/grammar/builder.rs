mod precedence;
mod registration;

use super::{
    BuildError, CompiledRules, ParsePhase, SyntaxPlugin, SyntaxRule, block::BlockPolicy,
    plugin::TextFactory,
};
use markdown_definitions::RegistrationHandle;
use std::sync::Arc;

#[derive(Clone, Default)]
pub struct GrammarBuilder {
    registrations: Vec<RegisteredPlugin>,
    rules: Vec<RuleSlot>,
    precedence: Vec<(usize, usize)>,
}

/// The implementation and its rules are owned by the registration snapshot.
#[derive(Clone, Copy)]
struct RuleSlot {
    plugin: usize,
    local: usize,
}

#[derive(Clone)]
struct RegisteredPlugin {
    handle: Option<RegistrationHandle>,
    implementation: SyntaxPlugin,
}

/// A validated order tied to the exact plugin registrations it was resolved against.
pub struct ResolvedRules<'a> {
    definition: &'a GrammarBuilder,
    order: Vec<usize>,
    pub(super) text_factory: TextFactory,
    pub(super) block_policy: Option<Arc<dyn BlockPolicy>>,
}

impl ResolvedRules<'_> {
    pub fn plugins(&self) -> impl ExactSizeIterator<Item = &SyntaxPlugin> + Clone {
        self.definition.plugins()
    }

    pub fn rules(&self) -> impl ExactSizeIterator<Item = (&SyntaxPlugin, &SyntaxRule)> {
        self.definition.ordered_rules(&self.order)
    }

    pub fn describe(&self) -> String {
        self.definition.describe_order(&self.order)
    }

    #[must_use]
    pub fn compile(self) -> CompiledRules {
        CompiledRules::new(self)
    }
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

    pub fn plugins(&self) -> impl ExactSizeIterator<Item = &SyntaxPlugin> + Clone {
        self.registrations.iter().map(|entry| &entry.implementation)
    }

    pub fn rule_count(&self) -> usize {
        self.rules.len()
    }

    pub fn rules(&self) -> Result<impl Iterator<Item = &SyntaxRule>, BuildError> {
        Ok(self.ordered_indices()?.into_iter().map(|i| self.rule(i)))
    }

    pub fn resolve(&self) -> Result<ResolvedRules<'_>, BuildError> {
        super::names::validate(self.plugins())?;

        let mut providers = self.plugins().filter_map(SyntaxPlugin::text_factory);
        let text_factory = providers.next().ok_or_else(|| BuildError::Missing {
            element: "text provider".into(),
        })?;

        if providers.next().is_some() {
            return Err(BuildError::Duplicate {
                element: "text provider".into(),
            });
        }

        let fallback = self.fallback()?.ok_or_else(|| BuildError::Missing {
            element: "block fallback".into(),
        })?;

        let mut policies = self.plugins().filter_map(SyntaxPlugin::sequence_policy);
        let block_policy = policies.next();

        if policies.next().is_some() {
            return Err(BuildError::Duplicate {
                element: "block sequence policy".into(),
            });
        }

        Ok(ResolvedRules {
            definition: self,
            text_factory: text_factory.clone(),
            block_policy: block_policy.cloned(),
            order: self.resolve_order(Some(fallback))?,
        })
    }

    fn entry(&self, index: usize) -> (&SyntaxPlugin, &SyntaxRule) {
        let slot = self.rules[index];
        let plugin = &self.registrations[slot.plugin].implementation;
        (plugin, &plugin.rules()[slot.local])
    }

    fn rule(&self, index: usize) -> &SyntaxRule {
        self.entry(index).1
    }

    fn registered_rules(&self) -> impl ExactSizeIterator<Item = &SyntaxRule> {
        (0..self.rules.len()).map(|index| self.rule(index))
    }

    fn ordered_rules<'a>(
        &'a self,
        order: &'a [usize],
    ) -> impl ExactSizeIterator<Item = (&'a SyntaxPlugin, &'a SyntaxRule)> {
        order.iter().map(|&index| self.entry(index))
    }

    pub fn describe(&self) -> Result<String, BuildError> {
        Ok(self.describe_order(&self.ordered_indices()?))
    }

    fn describe_order(&self, order: &[usize]) -> String {
        let mut lines = vec![];

        for plugin in self.plugins() {
            lines.push(format!("plugin: {}", plugin.description()));

            if plugin.has_text_provider() {
                lines.push(format!("text provider: {}", plugin.description()));
            }
        }

        for phase in ParsePhase::ALL {
            for (plugin, rule) in self.ordered_rules(order) {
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

    pub fn build_parser(&self) -> Result<super::Parser, BuildError> {
        Ok(super::Parser::new(&self.build()?))
    }

    pub fn build(&self) -> Result<CompiledRules, BuildError> {
        Ok(self.resolve()?.compile())
    }
}
