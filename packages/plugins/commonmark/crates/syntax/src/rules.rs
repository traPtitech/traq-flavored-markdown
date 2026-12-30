//! Typed anchors shared by CommonMark syntax and derived profiles.

use markdown_parser::grammar::{Block, Inline, RuleId};

pub const DEFINITION: RuleId<Block> = RuleId::new("commonmark/references", "definition");
pub const BLANK: RuleId<Block> = RuleId::new("commonmark/core", "blank");
pub const FENCE: RuleId<Block> = RuleId::new("commonmark/fence", "fence");
pub const INDENTED: RuleId<Block> = RuleId::new("commonmark/indented", "indented");
pub const QUOTE: RuleId<Block> = RuleId::new("commonmark/quote", "quote");
pub const LIST: RuleId<Block> = RuleId::new("commonmark/list", "list");
pub const PARAGRAPH: RuleId<Block> = RuleId::new("commonmark/core", "paragraph");
pub const HEADING: RuleId<Block> = RuleId::new("commonmark/heading", "heading");
pub const THEMATIC: RuleId<Block> = RuleId::new("commonmark/thematic", "thematic");

pub const CLOSE: RuleId<Inline> = RuleId::new("commonmark/references", "close");
pub const ESCAPE: RuleId<Inline> = RuleId::new("commonmark/escape", "escape");
pub const CODE: RuleId<Inline> = RuleId::new("commonmark/code", "code");
pub const EMPHASIS: RuleId<Inline> = RuleId::new("commonmark/emphasis", "emphasis");
pub const LINK: RuleId<Inline> = RuleId::new("commonmark/link", "link");
pub const IMAGE: RuleId<Inline> = RuleId::new("commonmark/image", "image");
pub const AUTOLINK: RuleId<Inline> = RuleId::new("commonmark/autolink", "autolink");
pub const ENTITY: RuleId<Inline> = RuleId::new("commonmark/entity", "entity");
pub const NEWLINE: RuleId<Inline> = RuleId::new("commonmark/newline", "newline");

pub const HTML_BLOCK: RuleId<Block> = RuleId::new("commonmark/html", "html");
pub const HTML_INLINE: RuleId<Inline> = RuleId::new("commonmark/html", "html");
