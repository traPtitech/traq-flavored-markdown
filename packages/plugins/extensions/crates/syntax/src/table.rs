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
                if probe.context::<Interrupt>() != Some(&Interrupt::Paragraph)
                    || !cells::can_start(probe.line())
                {
                    return Ok(false);
                }

                Ok(probe
                    .next_line()?
                    .is_some_and(|next| cells::scan_header(probe.line(), next, |_| {})))
            });

        SyntaxPlugin::from_rule(&markdown_extensions_contracts::declarations().table, rule)
    });

    &PLUGIN
}
