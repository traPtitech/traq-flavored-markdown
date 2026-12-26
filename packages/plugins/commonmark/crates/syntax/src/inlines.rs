mod basic;
pub(crate) mod destination;
pub mod emphasis;
pub mod entities;
pub mod links;
pub mod url;

use markdown_parser::grammar::RuleId;
use markdown_parser::rules::inline::InlineRule;

pub struct Rules {
    pub escape: InlineRule,
    pub code: InlineRule,
    pub emphasis: InlineRule,
    pub link: InlineRule,
    pub autolink: InlineRule,
    pub entity: InlineRule,
    pub newline: InlineRule,
}

pub(crate) fn rules() -> Rules {
    Rules {
        escape: InlineRule::new(b"\\", basic::escape)
            .identified_by(RuleId::new("commonmark/core", "escape")),
        code: InlineRule::new(b"`", basic::code)
            .identified_by(RuleId::new("commonmark/core", "code")),
        emphasis: InlineRule::new(b"*_", emphasis::emphasis)
            .identified_by(RuleId::new("commonmark/core", "emphasis")),

        link: InlineRule::new(b"[!]", links::link)
            .identified_by(RuleId::new("commonmark/core", "link")),

        autolink: InlineRule::new(b"<", links::autolink)
            .identified_by(RuleId::new("commonmark/core", "autolink")),

        entity: InlineRule::new(b"&", basic::entity)
            .identified_by(RuleId::new("commonmark/core", "entity")),
        newline: InlineRule::new(b"\n", basic::newline)
            .identified_by(RuleId::new("commonmark/core", "newline")),
    }
}

impl Rules {
    pub(crate) fn register(&self, plugin: &mut markdown_parser::grammar::SyntaxPlugin) {
        plugin.add(&self.escape);
        plugin.add(&self.code);
        plugin.add(&self.emphasis);
        plugin.add(&self.link);
        plugin.add(&self.autolink);
        plugin.add(&self.entity);
        plugin.add(&self.newline);
    }
}
