//! Typed anchors shared by traQ syntax and profile precedence.

use markdown_parser::grammar::{Block, Inline, RuleId};
use markdown_traq_contracts::Feature;

pub const BLANK: RuleId<Block> = RuleId::new(Feature::Spacing.key(), "blank");
pub const JSON_REFERENCE: RuleId<Inline> = RuleId::new(Feature::References.key(), "json_reference");
pub const SPOILER: RuleId<Inline> = RuleId::new(Feature::Spoiler.key(), "spoiler");
pub const STAMP: RuleId<Inline> = RuleId::new(Feature::Stamp.key(), "stamp");
