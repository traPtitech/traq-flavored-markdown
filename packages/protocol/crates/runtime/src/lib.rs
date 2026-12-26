//! Shared grammar requests and parsing for hosts that supply their own catalog.
#![forbid(unsafe_code)]

pub mod output;

use markdown_grammar::{Catalog, GrammarConfiguration, GrammarConfigurationError};
use markdown_parser::{CompiledRules, Document, ParseError, Parser, syntax::ParsedSyntax};
use markdown_runtime_wire::{Error, ErrorCode, ParseMode};

pub fn compile(catalog: &Catalog, source: &str) -> Result<CompiledRules, Error> {
    let configuration: GrammarConfiguration =
        serde_json::from_str(source).map_err(Error::request)?;

    configuration.compile(catalog).map_err(configuration_error)
}

fn configuration_error(error: GrammarConfigurationError) -> Error {
    match error {
        GrammarConfigurationError::Order(name) => {
            let mut error = Error::new(
                ErrorCode::InvalidGrammar,
                format!("unknown rule order {name}"),
            );
            error.path = Some("$.order".into());
            error
        }

        GrammarConfigurationError::Selection { index, cause } => {
            let mut error = Error::new(ErrorCode::InvalidGrammar, cause);
            error.path = Some(format!("$.plugins[{index}]").into());
            error
        }

        GrammarConfigurationError::Limit { limit, actual } => {
            let mut error = Error::limit("grammar_plugins", limit, Some(actual));
            error.path = Some("$.plugins".into());
            error
        }
        GrammarConfigurationError::Build(cause) => Error::new(ErrorCode::InvalidGrammar, cause),
    }
}

pub fn parse(grammar: &CompiledRules, source: &str, mode: ParseMode) -> Result<Document, Error> {
    parse_document(&Parser::new(grammar), source, mode).map_err(Error::from)
}

fn parse_document(parser: &Parser, source: &str, mode: ParseMode) -> Result<Document, ParseError> {
    match mode {
        ParseMode::Document => parser.parse(source),
        ParseMode::Inline => parser.parse_inline(source),
    }
}

pub fn parse_with_syntax(
    grammar: &CompiledRules,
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
    use markdown_grammar::{CatalogBuilder, RuleOrder};

    #[test]
    fn compile_distinguishes_malformed_json_and_excessive_selections() {
        let catalog = CatalogBuilder::new().build().unwrap();
        let error = compile(&catalog, "{").unwrap_err();
        assert!(matches!(error.code, ErrorCode::InvalidRequest));

        let request = serde_json::json!({
            "order": "example/v1",
            "plugins": vec![serde_json::json!({"plugin": "example/foo"}); 257],
        });
        let error = compile(&catalog, &request.to_string()).unwrap_err();
        assert!(matches!(error.code, ErrorCode::ResourceLimit));
        assert_eq!(error.resource.as_deref(), Some("grammar_plugins"));
        assert_eq!(error.path.as_deref(), Some("$.plugins"));
        assert_eq!(error.limit, Some(256));
        assert_eq!(error.actual, Some(257));
    }

    #[test]
    fn compile_reports_unknown_order_and_plugin_paths() {
        let empty = CatalogBuilder::new().build().unwrap();
        let request = r#"{"order":"example/v1","plugins":[{"plugin":"example/missing"}]}"#;

        let error = compile(&empty, request).unwrap_err();
        assert!(matches!(error.code, ErrorCode::InvalidGrammar));
        assert_eq!(error.path.as_deref(), Some("$.order"));

        let order = RuleOrder {
            block: vec![],
            inline: vec![],
            text: vec![],
        };

        let mut builder = CatalogBuilder::new();
        builder.register_order("example/v1", order).unwrap();
        let catalog = builder.build().unwrap();

        let error = compile(&catalog, request).unwrap_err();
        assert!(matches!(error.code, ErrorCode::InvalidGrammar));
        assert_eq!(error.path.as_deref(), Some("$.plugins[0]"));
    }
}
