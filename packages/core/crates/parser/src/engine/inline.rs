mod rules;
pub use rules::{InlineDefinition, InlineRule, TextDefinition, TextRule};
mod apply;
mod brackets;
mod delimiters;
mod scan;
mod text;
mod token;
mod tree;

pub(super) use scan::parse;
pub use scan::{InlineInput, TextInput, TextMatch};
pub use token::{BracketInfo, DelimiterPolicy, DelimiterRun, InlineAction, InlineMatch, Pairing};
