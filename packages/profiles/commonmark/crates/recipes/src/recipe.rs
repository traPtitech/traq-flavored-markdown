use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Recipe {
    order: String,
    plugins: Vec<Selection>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Selection {
    plugin: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    variant: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Changes {
    order: String,
    #[serde(default)]
    with: Vec<Selection>,
    #[serde(default)]
    without: Vec<String>,
}

impl Recipe {
    pub fn commonmark() -> Self {
        serde_json::from_str(include_str!("../../../recipes/commonmark.json"))
            .expect("valid CommonMark profile")
    }

    /// Preserve inherited positions and append new plugins in declaration order.
    #[must_use]
    pub fn extend(mut self, json: &str) -> Self {
        let changes: Changes = serde_json::from_str(json).expect("valid profile changes");
        let mut selected = HashSet::new();

        for entry in &self.plugins {
            assert!(
                selected.insert(entry.plugin.as_str()),
                "duplicate plugin {} in {}",
                entry.plugin,
                self.order
            );
        }

        let mut changed = HashSet::new();

        for name in changes
            .without
            .iter()
            .chain(changes.with.iter().map(|entry| &entry.plugin))
        {
            assert!(
                changed.insert(name),
                "duplicate change for {name} in {}",
                changes.order
            );
        }

        for name in &changes.without {
            assert!(
                selected.remove(name.as_str()),
                "unknown plugin {name} in {}",
                changes.order
            );
        }

        self.plugins
            .retain(|entry| !changes.without.contains(&entry.plugin));

        for entry in changes.with {
            if let Some(current) = self.plugins.iter_mut().find(|p| p.plugin == entry.plugin) {
                if entry.variant.is_some() {
                    current.variant = entry.variant;
                }
            } else {
                self.plugins.push(entry);
            }
        }

        self.order = changes.order;
        self
    }

    pub fn write(&self, filename: &str) {
        super::write(filename, self);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn base() -> Recipe {
        serde_json::from_value(json!({
            "order": "base",
            "plugins": [{"plugin": "spoiler", "variant": "bang"}, {"plugin": "stamp"}]
        }))
        .unwrap()
    }

    #[test]
    fn updates_variants_in_place_and_inherits_omitted_variants() {
        let recipe = base()
            .extend(r#"{"order":"changed","with":[{"plugin":"spoiler","variant":"other"}]}"#)
            .extend(r#"{"order":"derived","with":[{"plugin":"spoiler"},{"plugin":"extra"}]}"#);

        assert_eq!(
            serde_json::to_value(recipe).unwrap(),
            json!({
                "order": "derived",
                "plugins": [
                    {"plugin": "spoiler", "variant": "other"},
                    {"plugin": "stamp"},
                    {"plugin": "extra"}
                ]
            })
        );
    }

    #[test]
    fn restoring_a_removed_plugin_appends_it_without_the_old_variant() {
        let recipe = base()
            .extend(r#"{"order":"removed","without":["spoiler"]}"#)
            .extend(r#"{"order":"restored","with":[{"plugin":"spoiler"}]}"#);

        assert_eq!(
            serde_json::to_value(recipe).unwrap(),
            json!({"order":"restored","plugins":[{"plugin":"stamp"},{"plugin":"spoiler"}]})
        );
    }

    #[test]
    #[should_panic(expected = "duplicate plugin stamp in base")]
    fn rejects_duplicate_base_plugins() {
        let mut recipe = base();
        recipe.plugins[0].plugin = "stamp".into();
        let _ = recipe.extend(r#"{"order":"derived"}"#);
    }

    #[test]
    #[should_panic(expected = "unknown plugin missing in derived")]
    fn rejects_unknown_removals() {
        let _ = base().extend(r#"{"order":"derived","without":["missing"]}"#);
    }

    #[test]
    #[should_panic(expected = "duplicate change for spoiler in derived")]
    fn rejects_conflicting_changes() {
        let _ = base()
            .extend(r#"{"order":"derived","without":["spoiler"],"with":[{"plugin":"spoiler"}]}"#);
    }

    #[test]
    #[should_panic(expected = "duplicate change for spoiler in derived")]
    fn rejects_duplicate_additions() {
        let _ = base().extend(
            r#"{"order":"derived","with":[{"plugin":"spoiler"},{"plugin":"spoiler","variant":"new"}]}"#,
        );
    }

    #[test]
    #[should_panic(expected = "duplicate change for spoiler in derived")]
    fn rejects_duplicate_removals() {
        let _ = base().extend(r#"{"order":"derived","without":["spoiler","spoiler"]}"#);
    }
}
