mod basic;
pub(crate) mod destination;
pub mod emphasis;
pub mod entities;
pub mod links;
pub mod url;

use markdown_parser::grammar::RuleId;
use markdown_parser::rules::inline::InlineRule;
use std::sync::LazyLock;

pub(crate) static CLOSE: LazyLock<InlineRule> = LazyLock::new(|| {
    InlineRule::new(b"]", links::close).identified_by(RuleId::new("commonmark/references", "close"))
});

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
        escape: InlineRule::new(b"\\", basic::escape)
            .identified_by(RuleId::new("commonmark/escape", "escape")),
        code: InlineRule::new(b"`", basic::code)
            .identified_by(RuleId::new("commonmark/code", "code")),
        emphasis: InlineRule::new(b"*_", emphasis::emphasis)
            .identified_by(RuleId::new("commonmark/emphasis", "emphasis")),

        link: InlineRule::new(b"[", links::link)
            .identified_by(RuleId::new("commonmark/link", "link")),

        image: InlineRule::new(b"![", links::image)
            .identified_by(RuleId::new("commonmark/image", "image")),
        close: CLOSE.clone(),
        autolink: InlineRule::new(b"<", links::autolink)
            .identified_by(RuleId::new("commonmark/autolink", "autolink")),

        entity: InlineRule::new(b"&", basic::entity)
            .identified_by(RuleId::new("commonmark/entity", "entity")),
        newline: InlineRule::new(b"\n", basic::newline)
            .identified_by(RuleId::new("commonmark/newline", "newline")),
    }
}
