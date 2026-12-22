//! Shared grammar requests and parsing for hosts that supply their own catalog.
#![forbid(unsafe_code)]

pub mod output;

use markdown_parser::{Document, Grammar, ParseError, Parser, syntax::ParsedSyntax};
use markdown_runtime_grammar::{Catalog, GrammarConfiguration, GrammarConfigurationError};
use markdown_runtime_wire::{Error, ParseMode};

pub fn compile(catalog: &Catalog, source: &str) -> Result<Grammar, Error> {
    let configuration: GrammarConfiguration =
        serde_json::from_str(source).map_err(Error::request)?;

    configuration.compile(catalog).map_err(configuration_error)
}

fn configuration_error(error: GrammarConfigurationError) -> Error {
    match error {
        GrammarConfigurationError::Order(name) => {
            let mut error = Error::request(format!("unknown rule order {name}"));
            error.path = Some("$.order".into());
            error
        }

        GrammarConfigurationError::Selection { index, cause } => {
            let mut error = Error::request(cause);
            error.path = Some(format!("$.plugins[{index}]").into());
            error
        }

        GrammarConfigurationError::Limit => Error::request("grammar configuration limit exceeded"),
        GrammarConfigurationError::Build(cause) => Error::request(cause),
    }
}

pub fn parse(grammar: &Grammar, source: &str, mode: ParseMode) -> Result<Document, Error> {
    parse_document(&Parser::new(grammar), source, mode).map_err(Error::from)
}

fn parse_document(parser: &Parser, source: &str, mode: ParseMode) -> Result<Document, ParseError> {
    match mode {
        ParseMode::Document => parser.parse(source),
        ParseMode::Inline => parser.parse_inline(source),
    }
}

pub fn parse_with_syntax(
    grammar: &Grammar,
    source: &str,
    mode: ParseMode,
) -> Result<ParsedSyntax, Error> {
    parse_syntax(&Parser::new(grammar), source, mode).map_err(Error::from)
}

fn parse_syntax(
    parser: &Parser,
    source: &str,
    mode: ParseMode,
) -> Result<ParsedSyntax, ParseError> {
    match mode {
        ParseMode::Document => parser.parse_with_syntax(source),
        ParseMode::Inline => parser.parse_inline_with_syntax(source),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_runtime_grammar::RuleOrder;
    use markdown_runtime_wire::ErrorCode;

    #[test]
    fn compile_reports_unknown_order_and_plugin_paths() {
        let mut catalog = Catalog::default();
        let request = r#"{"order":"example/v1","plugins":[{"plugin":"example/missing"}]}"#;

        let error = compile(&catalog, request).unwrap_err();
        assert!(matches!(error.code, ErrorCode::InvalidRequest));
        assert_eq!(error.path.as_deref(), Some("$.order"));

        let order = RuleOrder {
            block: vec![],
            inline: vec![],
            text: vec![],
        };
        catalog.register_order("example/v1", order).unwrap();

        let error = compile(&catalog, request).unwrap_err();
        assert!(matches!(error.code, ErrorCode::InvalidRequest));
        assert_eq!(error.path.as_deref(), Some("$.plugins[0]"));
    }
}
