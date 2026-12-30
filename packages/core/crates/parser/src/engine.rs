pub mod block;
mod build_error;
mod builder;
mod compiled;
mod dispatch;
mod error;
pub mod inline;
mod limits;
mod names;
mod output;
mod parser;
mod plugin;
mod rule;
pub mod source;
mod state;
pub mod syntax;
mod syntax_rule;

#[cfg(test)]
mod tests;

pub use build_error::BuildError;
pub use builder::{GrammarBuilder, ResolvedRules};
pub use compiled::CompiledRules;
pub use error::{ParseError, ParsePhase};
pub use limits::{Budget, ParseLimits, ParseResource};
pub use markdown_definitions::PluginGroup;
pub use parser::Parser;
pub use plugin::SyntaxPlugin;
pub use rule::{Rule, RuleId, RuleKey, RulePhase};
pub use state::ParseState;
pub use syntax_rule::SyntaxRule;
