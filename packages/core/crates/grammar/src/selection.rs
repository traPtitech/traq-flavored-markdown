use crate::{Catalog, GrammarConfiguration, GrammarConfigurationError, PluginSelection};
use markdown_parser::{BuildError, CompiledRules, GrammarBuilder};
use std::{collections::HashMap, sync::Arc};

/// A plugin choice, independent of the runtime implementing it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Plugin<'a> {
    key: &'a str,
    variant: Option<&'a str>,
}

impl<'a> Plugin<'a> {
    /// Plugin keys are nonempty. The runtime resolves their names against its catalog.
    pub const fn new(key: &'a str) -> Option<Self> {
        if key.is_empty() {
            return None;
        }

        Some(Self { key, variant: None })
    }

    pub const fn with_variant(self, variant: &'a str) -> Option<Self> {
        if variant.is_empty() {
            return None;
        }

        Some(Self {
            variant: Some(variant),
            ..self
        })
    }

    pub fn key(self) -> &'a str {
        self.key
    }

    pub fn variant(self) -> Option<&'a str> {
        self.variant
    }
}

impl From<Plugin<'_>> for PluginSelection {
    fn from(plugin: Plugin<'_>) -> Self {
        Self {
            plugin: plugin.key.to_owned(),
            variant: plugin.variant.map(str::to_owned),
        }
    }
}

/// An immutable grammar with one selection per key, sorted independently of rule precedence.
///
/// ```
/// use markdown_grammar::{Grammar, Plugin};
/// let core = Plugin::new("commonmark/core").unwrap();
/// let heading = Plugin::new("commonmark/heading").unwrap();
/// let base = Grammar::of("commonmark", [core])?;
/// let headings = base.with(heading);
/// assert_eq!(headings.without(heading), base);
/// # Ok::<(), markdown_grammar::GrammarConfigurationError>(())
/// ```
///
/// ```compile_fail
/// use markdown_grammar::Grammar;
/// let mut grammar = Grammar::of("example", []).unwrap();
/// grammar.configuration().plugins.clear();
/// ```
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Grammar(Arc<GrammarConfiguration>);

fn validate_order(order: &str) -> Result<(), GrammarConfigurationError> {
    if order.is_empty() {
        return Err(GrammarConfigurationError::Order(order.into()));
    }

    Ok(())
}

// Host configurations and their diagnostic indices follow UTF-16 code unit order.
fn compare_keys(a: &str, b: &str) -> std::cmp::Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

impl Grammar {
    /// An explicit variant wins over an unspecified one, regardless of input order.
    pub fn of<'a>(
        order: impl Into<String>,
        plugins: impl IntoIterator<Item = Plugin<'a>>,
    ) -> Result<Self, GrammarConfigurationError> {
        let order = order.into();
        validate_order(&order)?;

        let mut selected = HashMap::new();

        for (index, plugin) in plugins.into_iter().enumerate() {
            let variant = selected.entry(plugin.key).or_insert(None);

            if let Some(requested) = plugin.variant {
                if variant.is_some_and(|current| current != requested) {
                    return Err(GrammarConfigurationError::Selection {
                        index,
                        cause: BuildError::Duplicate {
                            element: format!("conflicting variants for {}", plugin.key),
                        },
                    });
                }

                *variant = Some(requested);
            }
        }

        let mut plugins: Vec<PluginSelection> = selected
            .into_iter()
            .map(|(key, variant)| Plugin { key, variant }.into())
            .collect();

        plugins.sort_unstable_by(|a, b| compare_keys(&a.plugin, &b.plugin));

        Ok(Self(Arc::new(GrammarConfiguration { order, plugins })))
    }

    pub fn order(&self) -> &str {
        &self.0.order
    }

    pub fn plugins(&self) -> impl ExactSizeIterator<Item = Plugin<'_>> + DoubleEndedIterator {
        self.0.plugins.iter().map(|selection| Plugin {
            key: &selection.plugin,
            variant: selection.variant.as_deref(),
        })
    }

    pub fn configuration(&self) -> &GrammarConfiguration {
        &self.0
    }

    pub fn with_order(&self, order: &str) -> Result<Self, GrammarConfigurationError> {
        validate_order(order)?;
        if self.order() == order {
            return Ok(self.clone());
        }

        let mut next = self.clone();
        order.clone_into(&mut Arc::make_mut(&mut next.0).order);
        Ok(next)
    }

    fn position(&self, key: &str) -> Result<usize, usize> {
        self.0
            .plugins
            .binary_search_by(|item| compare_keys(&item.plugin, key))
    }

    /// Replacing a variant requires an explicit choice.
    #[must_use]
    pub fn with(&self, plugin: Plugin<'_>) -> Self {
        let mut next = self.clone();

        match self.position(plugin.key) {
            Ok(index) => {
                if let Some(variant) = plugin.variant
                    && self.0.plugins[index].variant.as_deref() != Some(variant)
                {
                    Arc::make_mut(&mut next.0).plugins[index].variant = Some(variant.to_owned());
                }
            }
            Err(index) => Arc::make_mut(&mut next.0)
                .plugins
                .insert(index, plugin.into()),
        }

        next
    }

    #[must_use]
    pub fn without(&self, plugin: Plugin<'_>) -> Self {
        let mut next = self.clone();

        if let Ok(index) = self.position(plugin.key) {
            Arc::make_mut(&mut next.0).plugins.remove(index);
        }

        next
    }

    pub fn builder(&self, catalog: &Catalog) -> Result<GrammarBuilder, GrammarConfigurationError> {
        self.0.builder(catalog)
    }

    pub fn compile(&self, catalog: &Catalog) -> Result<CompiledRules, GrammarConfigurationError> {
        self.0.compile(catalog)
    }
}
