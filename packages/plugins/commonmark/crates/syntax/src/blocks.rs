mod container;
mod definition;
mod leaf;
mod list;
mod markers;
mod paragraph;
mod policy;
pub mod quote;

use markdown_parser::grammar::{Block, RuleId};
use markdown_parser::rules::block::{BlockRule, BlockStart};
pub use markdown_syntax::Interrupt;
use std::sync::LazyLock;

pub(super) struct CommonmarkBlocks;

pub const HEADING: RuleId<Block> = RuleId::new("commonmark/heading", "heading");

pub const THEMATIC: RuleId<Block> = RuleId::new("commonmark/thematic", "thematic");

pub(crate) static DEFINITION: LazyLock<BlockRule> = LazyLock::new(|| {
    BlockRule::new(definition::parse)
        .identified_by(RuleId::new("commonmark/references", "definition"))
});

pub struct Rules {
    pub definition: BlockRule,
    pub blank: BlockRule,
    pub fence: BlockRule,
    pub indented: BlockRule,
    pub heading: BlockRule,
    pub thematic: BlockRule,
    pub quote: BlockRule,
    pub list: BlockRule,
    pub paragraph: BlockRule,
}

pub(crate) fn rules() -> Rules {
    Rules {
        definition: DEFINITION.clone(),

        blank: BlockRule::new(|input, _| {
            Ok(markers::blank(input.current()).then(|| BlockStart::ignore(input.start + 1)))
        })
        .identified_by(RuleId::new("commonmark/core", "blank"))
        .interrupts(|probe| markers::blank(probe.line)),

        fence: BlockRule::new(leaf::fenced)
            .identified_by(RuleId::new("commonmark/fence", "fence"))
            .interrupts(|probe| markers::fence(probe.line).is_some()),

        indented: BlockRule::new(leaf::indented)
            .identified_by(RuleId::new("commonmark/indented", "indented")),

        heading: BlockRule::new(leaf::atx)
            .identified_by(HEADING)
            .interrupts(|probe| markers::heading(probe.line).is_some()),

        thematic: BlockRule::new(leaf::thematic_break)
            .identified_by(THEMATIC)
            .interrupts(|probe| !probe.line.starts_with("    ") && markers::thematic(probe.line)),

        quote: BlockRule::new(quote::parse)
            .identified_by(RuleId::new("commonmark/quote", "quote"))
            .interrupts(|probe| markers::quote(probe.line).is_some()),

        list: BlockRule::new(list::parse)
            .identified_by(RuleId::new("commonmark/list", "list"))
            .interrupts(|probe| {
                markers::item(probe.line).is_some_and(|m| {
                    probe.context::<Interrupt>() == Some(&Interrupt::QuoteContinuation)
                        || ((!m.ordered || m.start == 1)
                            && !markers::blank(&probe.line[m.content..]))
                })
            }),

        paragraph: BlockRule::fallback(|input, _| {
            let setext = input.has_rule(HEADING);
            Ok(BlockStart::leaf(move |input, budget| {
                paragraph::finish(input, budget, setext)
            }))
        })
        .identified_by(RuleId::new("commonmark/core", "paragraph")),
    }
}
