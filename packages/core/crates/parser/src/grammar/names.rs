use super::{BuildError, SyntaxPlugin};
use std::collections::HashSet;

fn duplicate(scope: String, name: &str) -> BuildError {
    BuildError::DuplicateName {
        scope,
        name: name.into(),
    }
}

impl SyntaxPlugin {
    /// Diagnostic names must be unique within each phase of this plugin.
    pub fn validate_rule_names(&self) -> Result<(), BuildError> {
        let mut names = HashSet::new();

        for rule in self.rules() {
            if let Some(name) = rule.name()
                && !names.insert((rule.phase(), name))
            {
                return Err(duplicate(
                    format!("{} / {}", self.description(), rule.phase()),
                    name,
                ));
            }
        }

        Ok(())
    }
}

/// Only namespaces reached through the selected plugins participate.
pub(super) fn validate<'a>(
    plugins: impl Iterator<Item = &'a SyntaxPlugin> + Clone,
) -> Result<(), BuildError> {
    for plugin in plugins.clone() {
        plugin.validate_rule_names()?;
    }

    markdown_definitions::validate_names(plugins.map(SyntaxPlugin::declaration))
        .map_err(|error| duplicate(error.scope, &error.name))
}
