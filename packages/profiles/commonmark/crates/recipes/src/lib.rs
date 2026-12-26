//! Expand profile selections and rule precedence once at build time.
#![forbid(unsafe_code)]

mod recipe;
pub use recipe::Recipe;

use serde::{Deserialize, Serialize};
use std::{collections::HashSet, env, fs, path::PathBuf};

fn write(filename: &str, value: &impl Serialize) {
    let output = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo output directory"));
    fs::write(output.join(filename), serde_json::to_vec(value).unwrap())
        .expect("write expanded profile");
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Order<T = String> {
    block: Vec<T>,
    inline: Vec<T>,
    text: Vec<T>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Insertion {
    before: Option<String>,
    rules: Vec<String>,
    #[serde(default, rename = "move")]
    move_existing: bool,
}

fn position(phase: &str, order: &[String], rule: &str) -> usize {
    order
        .iter()
        .position(|candidate| candidate == rule)
        .unwrap_or_else(|| panic!("unknown {phase} rule {rule}"))
}

impl Order {
    pub fn standard() -> Self {
        let base: Self = serde_json::from_str(include_str!("../../../recipes/order.json"))
            .expect("valid CommonMark order");

        base.extend(include_str!("../../../recipes/order-extensions.json"))
    }

    #[must_use]
    pub fn extend(mut self, json: &str) -> Self {
        let changes: Order<Insertion> = serde_json::from_str(json).expect("valid rule insertions");

        for (phase, order, insertions) in [
            ("block", &mut self.block, changes.block),
            ("inline", &mut self.inline, changes.inline),
            ("text", &mut self.text, changes.text),
        ] {
            for insertion in insertions {
                if insertion.move_existing {
                    for rule in &insertion.rules {
                        order.remove(position(phase, order, rule));
                    }
                }

                let index = match insertion.before {
                    Some(anchor) => position(phase, order, &anchor),
                    None => order.len(),
                };

                order.splice(index..index, insertion.rules);
            }

            let mut seen = HashSet::new();

            for rule in order {
                assert!(seen.insert(rule.as_str()), "duplicate {phase} rule {rule}");
            }
        }

        self
    }

    pub fn write(&self, filename: &str) {
        write(filename, self);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moving_a_rule_only_changes_the_derived_order() {
        let next = Order::standard().extend(
            r#"{
                "block": [], "text": [],
                "inline": [{
                    "move": true, "rules": ["extensions/math/math"],
                    "before": "commonmark/escape/escape"
                }]
            }"#,
        );

        assert_eq!(next.inline[0], "extensions/math/math");
        assert_eq!(Order::standard().inline[0], "commonmark/escape/escape");
    }

    #[test]
    #[should_panic(expected = "unknown inline rule commonmark/fence/fence")]
    fn anchors_are_phase_specific() {
        let _ = Order::standard().extend(
            r#"{
                "block": [], "text": [],
                "inline": [{"before":"commonmark/fence/fence", "rules":["test/extra/code"]}]
            }"#,
        );
    }

    #[test]
    #[should_panic(expected = "duplicate text rule extensions/linkify/linkify")]
    fn rejects_duplicate_rules_in_the_same_phase() {
        let _ = Order::standard().extend(
            r#"{
                "block": [], "inline": [],
                "text": [{"rules":["extensions/linkify/linkify"]}]
            }"#,
        );
    }
}
