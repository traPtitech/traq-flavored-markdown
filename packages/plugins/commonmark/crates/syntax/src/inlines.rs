mod basic;
pub(crate) mod destination;
pub mod emphasis;
pub mod entities;
pub mod links;
pub mod url;

use crate::rules;
use markdown_parser::rules::inline::InlineRule;
use std::sync::LazyLock;

pub(crate) static CLOSE: LazyLock<InlineRule> =
    LazyLock::new(|| InlineRule::new(b"]", links::close).identified_by(rules::CLOSE));

pub struct Rules {
    pub escape: InlineRule,
    pub code: InlineRule,
    pub emphasis: InlineRule,
    pub link: InlineRule,
    pub image: InlineRule,
    pub close: InlineRule,
    pub autolink: InlineRule,
    pub entity: InlineRule,
    pub newline: InlineRule,
}

pub(crate) fn rules() -> Rules {
    Rules {
        escape: InlineRule::new(b"\\", basic::escape).identified_by(rules::ESCAPE),
        code: InlineRule::new(b"`", basic::code).identified_by(rules::CODE),
        emphasis: InlineRule::new(b"*_", emphasis::emphasis).identified_by(rules::EMPHASIS),

        link: InlineRule::new(b"[", links::link).identified_by(rules::LINK),

        image: InlineRule::new(b"![", links::image).identified_by(rules::IMAGE),
        close: CLOSE.clone(),
        autolink: InlineRule::new(b"<", links::autolink).identified_by(rules::AUTOLINK),

        entity: InlineRule::new(b"&", basic::entity).identified_by(rules::ENTITY),
        newline: InlineRule::new(b"\n", basic::newline).identified_by(rules::NEWLINE),
    }
}
