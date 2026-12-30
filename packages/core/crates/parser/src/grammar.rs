//! Plugin registration, precedence resolution and compilation of executable rules.

mod build_error;
mod builder;
mod compiled;
mod dispatch;
mod names;
mod plugin;
pub(crate) mod rule;
pub(crate) mod syntax_rule;

#[cfg(test)]
mod tests;

use crate::engine::{ParsePhase, Parser, block, inline};
pub use block::BlockDefinition as Block;
pub use build_error::BuildError;
pub use builder::{GrammarBuilder, ResolvedRules};
pub use compiled::CompiledRules;
pub use inline::{InlineDefinition as Inline, TextDefinition as Text};
pub use markdown_definitions::{PluginDeclaration, PluginGroup};
pub use plugin::SyntaxPlugin;
pub(crate) use plugin::TextFactory;
pub use rule::{RuleId, RuleKey, RulePhase};
use syntax_rule::SyntaxRule;
