pub mod block;
mod builder;
pub mod inline;
mod limits;
mod names;
mod parser;
mod plugin;
mod registry;
mod rule;
pub mod source;
mod state;
pub mod syntax;
mod syntax_rule;

#[cfg(test)]
mod tests;

pub use builder::{GrammarBuilder, ResolvedGrammar};
pub use limits::{Budget, ParseError, ParseLimits, ParsePhase, ParseResource};
pub use markdown_definitions::PluginGroup;
pub use parser::Parser;
pub use plugin::SyntaxPlugin;
pub use registry::{BuildError, Grammar};
pub use rule::{Rule, RuleId};
pub use state::ParseState;
pub use syntax_rule::SyntaxRule;
