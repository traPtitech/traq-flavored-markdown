//! Addresses shared by syntax implementations and profiles.

use markdown_extensions_contracts::Feature;
use markdown_parser::grammar::{Block, Inline, RuleId, Text};

pub const INLINE_MATH: RuleId<Inline> = RuleId::new(Feature::Math.key(), "math");
pub const BLOCK_MATH: RuleId<Block> = RuleId::new(Feature::Math.key(), "math");
pub const MARK: RuleId<Inline> = RuleId::new(Feature::Mark.key(), "mark");
pub const STRIKETHROUGH: RuleId<Inline> =
    RuleId::new(Feature::Strikethrough.key(), "strikethrough");
pub const TABLE: RuleId<Block> = RuleId::new(Feature::Table.key(), "table");
pub const INLINE_LINKIFY: RuleId<Inline> = RuleId::new(Feature::Linkify.key(), "linkify");
pub const TEXT_LINKIFY: RuleId<Text> = RuleId::new(Feature::Linkify.key(), "linkify");
