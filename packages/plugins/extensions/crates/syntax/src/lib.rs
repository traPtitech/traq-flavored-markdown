#![forbid(unsafe_code)]

use markdown_extensions_contracts::Feature;
use markdown_parser::grammar::SyntaxPlugin;
use std::sync::LazyLock;

pub mod linkify;
pub mod mark;
pub mod math;
pub mod rules;
pub mod strikethrough;
pub mod table;

pub fn linkify_syntax() -> &'static linkify::Syntax {
    static SYNTAX: LazyLock<linkify::Syntax> =
        LazyLock::new(|| linkify::Syntax::with_tld_pattern(linkify::TldPattern::default()));

    &SYNTAX
}

pub fn plugin(feature: Feature) -> &'static SyntaxPlugin {
    match feature {
        Feature::Math => math::plugin(),
        Feature::Mark => mark::plugin(),
        Feature::Strikethrough => strikethrough::plugin(),
        Feature::Table => table::plugin(),
        Feature::Linkify => &linkify_syntax().plugin,
    }
}
