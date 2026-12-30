mod container;
mod definition;
mod fence;
mod leaf;
mod list;
mod markers;
mod paragraph;
mod policy;
pub mod quote;

use crate::rules;
use markdown_parser::rules::block::{BlockRule, BlockStart};
pub use markdown_syntax::Interrupt;
use std::sync::LazyLock;

pub(super) struct CommonmarkBlocks;

pub(crate) static DEFINITION: LazyLock<BlockRule> =
    LazyLock::new(|| BlockRule::new(definition::parse).identified_by(rules::DEFINITION));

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
        .identified_by(rules::BLANK)
        .interrupts_line(markers::blank),

        fence: BlockRule::new(fence::parse)
            .identified_by(rules::FENCE)
            .interrupts_line(|line| fence::Fence::opening(line).is_some()),

        indented: BlockRule::new(leaf::indented).identified_by(rules::INDENTED),

        heading: BlockRule::new(leaf::atx)
            .identified_by(rules::HEADING)
            .interrupts_line(|line| markers::heading(line).is_some()),

        thematic: BlockRule::new(leaf::thematic_break)
            .identified_by(rules::THEMATIC)
            .interrupts_line(|line| !line.starts_with("    ") && markers::thematic(line)),

        quote: BlockRule::new(quote::parse)
            .identified_by(rules::QUOTE)
            .interrupts_line(|line| markers::quote(line).is_some()),

        list: BlockRule::new(list::parse)
            .identified_by(rules::LIST)
            .interrupts(list::interrupts),

        paragraph: BlockRule::fallback(|input, _| {
            let setext = input.has_rule(rules::HEADING);
            Ok(BlockStart::leaf(move |input, budget| {
                paragraph::finish(input, budget, setext)
            }))
        })
        .identified_by(rules::PARAGRAPH),
    }
}
