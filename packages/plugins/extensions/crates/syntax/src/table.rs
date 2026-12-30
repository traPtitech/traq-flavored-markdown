use markdown_syntax::Interrupt;
mod cells;
mod parse;

pub use markdown_extensions_contracts::{Alignment, Cell, HeaderRow, Row, Table};

use crate::rules;
use markdown_parser::grammar::SyntaxPlugin;
use markdown_parser::rules::block::BlockRule;
use std::sync::LazyLock;

pub fn plugin() -> &'static SyntaxPlugin {
    static PLUGIN: LazyLock<SyntaxPlugin> = LazyLock::new(|| {
        let rule = BlockRule::new(parse::parse)
            .identified_by(rules::TABLE)
            .interrupts(|probe| {
                probe.context::<Interrupt>() == Some(&Interrupt::Paragraph)
                    && probe
                        .next
                        .is_some_and(|next| cells::alignment(probe.line, next).is_some())
            });

        SyntaxPlugin::from_rule(&markdown_extensions_contracts::declarations().table, rule)
    });

    &PLUGIN
}
