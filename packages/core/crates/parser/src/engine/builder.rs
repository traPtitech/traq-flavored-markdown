use super::rule::{RuleId, RulePhase};
use super::{BuildError, CompiledRules, ParsePhase, SyntaxPlugin, SyntaxRule, rule::Rule};
use markdown_definitions::RegistrationHandle;
use std::collections::BinaryHeap;

#[derive(Clone, Default)]
pub struct GrammarBuilder {
    registrations: Vec<RegisteredPlugin>,
    rules: Vec<(SyntaxPlugin, SyntaxRule)>,
    precedence: Vec<(SyntaxRule, SyntaxRule)>,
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
    pub(super) text_factory: super::plugin::TextFactory,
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

    /// Require one rule to precede another in the same phase. Constraints are
    /// resolved together when building the grammar. Cycles are configuration errors.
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
        for<'a> SyntaxRule: From<&'a Rule<T>>,
    {
        let (rule, anchor) = (SyntaxRule::from(rule), SyntaxRule::from(anchor));

        self.index(&rule)?;
        self.index(&anchor)?;
        self.precedence.push((rule, anchor));

        Ok(self)
    }

    /// Resolve public addresses against the current registration snapshots.
    ///
    /// ```compile_fail
    /// use markdown_parser::{GrammarBuilder, grammar::{Block, Inline, RuleId}};
    /// let block = RuleId::<Block>::new("app", "example");
    /// let inline = RuleId::<Inline>::new("app", "example");
    /// GrammarBuilder::new().before_id(block, inline);
    /// ```
    pub fn before_id<P: RulePhase>(
        &mut self,
        rule: RuleId<P>,
        anchor: RuleId<P>,
    ) -> Result<&mut Self, BuildError> {
        let selected = |id: RuleId<P>| {
            self.rules
                .iter()
                .find(|(_, rule)| rule.phase() == P::PHASE && rule.key() == Some(id.key()))
                .map(|(_, rule)| rule.clone())
                .ok_or_else(|| BuildError::Missing {
                    element: format!("{}/{}/{}", id.plugin, P::PHASE, id.name),
                })
        };

        let pair = (selected(rule)?, selected(anchor)?);
        self.precedence.push(pair);
        Ok(self)
    }

    pub fn plugins(&self) -> impl ExactSizeIterator<Item = &SyntaxPlugin> + Clone {
        self.registrations.iter().map(|entry| &entry.implementation)
    }

    pub fn rule_count(&self) -> usize {
        self.rules.len()
    }

    fn index(&self, rule: &SyntaxRule) -> Result<usize, BuildError> {
        self.rules
            .iter()
            .position(|(_, existing)| existing.same(rule))
            .ok_or_else(|| BuildError::Missing {
                element: rule.description(),
            })
    }

    /// Both exact orders and partial constraints must respect the same mandatory edges.
    fn block_precedence(
        rules: &[(SyntaxPlugin, SyntaxRule)],
    ) -> Result<impl Iterator<Item = (usize, usize)>, BuildError> {
        let blocks = rules.iter().enumerate().filter_map(|(index, (_, rule))| {
            if let SyntaxRule::Block(block) = rule {
                Some((index, block))
            } else {
                None
            }
        });

        let mut fallbacks = blocks
            .clone()
            .filter_map(|(index, block)| block.is_fallback().then_some(index));
        let fallback = fallbacks.next();

        if fallbacks.next().is_some() {
            return Err(BuildError::Duplicate {
                element: "block fallback".into(),
            });
        }

        Ok(blocks.filter_map(move |(index, _)| {
            let last = fallback?;
            (index != last).then_some((index, last))
        }))
    }

    fn ordered_indices(&self) -> Result<Vec<usize>, BuildError> {
        let count = self.rules.len();
        let mut block_precedence = Self::block_precedence(&self.rules)?.peekable();

        if self.precedence.is_empty() && block_precedence.peek().is_none() {
            return Ok((0..count).collect());
        }

        // Work from the end so an extension ordered before a core rule moves
        // forward, leaving trailing fallbacks such as paragraph in place. All
        // edges stay within one phase. Ties follow the registration order.
        let mut predecessors = vec![Vec::new(); count];
        let mut successors = vec![0; count];

        for (from, to) in block_precedence {
            predecessors[to].push(from);
            successors[from] += 1;
        }

        for (rule, anchor) in &self.precedence {
            let from = self.index(rule)?;
            let to = self.index(anchor)?;
            predecessors[to].push(from);
            successors[from] += 1;
        }

        let mut ready: BinaryHeap<_> = (0..count).filter(|&i| successors[i] == 0).collect();
        let mut order = Vec::with_capacity(count);

        while let Some(index) = ready.pop() {
            order.push(index);

            for &previous in &predecessors[index] {
                successors[previous] -= 1;
                if successors[previous] == 0 {
                    ready.push(previous);
                }
            }
        }

        if let Some(index) = successors.iter().position(|&n| n != 0) {
            return Err(BuildError::PrecedenceCycle {
                phase: self.rules[index].1.phase(),
            });
        }

        order.reverse();
        Ok(order)
    }

    pub fn rules(&self) -> Result<impl Iterator<Item = &SyntaxRule>, BuildError> {
        Ok(self
            .ordered_indices()?
            .into_iter()
            .map(|i| &self.rules[i].1))
    }

    pub fn resolve(&self) -> Result<ResolvedRules<'_>, BuildError> {
        Ok(ResolvedRules {
            definition: self,
            text_factory: self.validate()?,
            order: self.ordered_indices()?,
        })
    }

    fn ordered_rules<'a>(
        &'a self,
        order: &'a [usize],
    ) -> impl ExactSizeIterator<Item = (&'a SyntaxPlugin, &'a SyntaxRule)> {
        order.iter().map(|&index| {
            let (plugin, rule) = &self.rules[index];
            (plugin, rule)
        })
    }

    /// Select an exact order satisfying all existing constraints atomically.
    pub fn reorder(&mut self, order: &[SyntaxRule]) -> Result<&mut Self, BuildError> {
        if order.len() != self.rules.len() {
            return Err(BuildError::Missing {
                element: "complete registered rule order".into(),
            });
        }

        let mut positions = vec![None; order.len()];
        let mut rules = Vec::with_capacity(order.len());

        for rule in order {
            let index = self.index(rule)?;
            if positions[index].replace(rules.len()).is_some() {
                return Err(BuildError::Duplicate {
                    element: rule.description(),
                });
            }

            rules.push(self.rules[index].clone());
        }

        if Self::block_precedence(&rules)?.any(|(from, to)| from > to) {
            return Err(BuildError::PrecedenceCycle {
                phase: ParsePhase::Block,
            });
        }

        for (rule, anchor) in &self.precedence {
            if positions[self.index(rule)?] >= positions[self.index(anchor)?] {
                return Err(BuildError::PrecedenceCycle {
                    phase: rule.phase(),
                });
            }
        }

        self.rules = rules;

        Ok(self)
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

    fn validate(&self) -> Result<super::plugin::TextFactory, BuildError> {
        super::names::validate(self.plugins())?;

        let mut providers = self.plugins().filter_map(|p| p.text_factory());

        let text_factory = providers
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

        if !self
            .plugins()
            .flat_map(SyntaxPlugin::block_rules)
            .any(|rule| rule.is_fallback())
        {
            return Err(BuildError::Missing {
                element: "block fallback".into(),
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

        Ok(text_factory)
    }

    pub fn build_parser(&self) -> Result<super::Parser, BuildError> {
        Ok(super::Parser::new(&self.build()?))
    }

    pub fn build(&self) -> Result<CompiledRules, BuildError> {
        Ok(self.resolve()?.compile())
    }
}
