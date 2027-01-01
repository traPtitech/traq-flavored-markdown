//! Shared parser modes and wire errors.
use markdown_parser::{ParseError, ParsePhase};
use serde::Serialize;

#[derive(Clone, Copy)]
#[repr(u32)]
pub enum ParseMode {
    Document = 0,
    Inline = 1,
}

impl TryFrom<u32> for ParseMode {
    type Error = Error;

    fn try_from(value: u32) -> Result<Self, Self::Error> {
        const DOCUMENT: u32 = ParseMode::Document as u32;
        const INLINE: u32 = ParseMode::Inline as u32;

        match value {
            DOCUMENT => Ok(Self::Document),
            INLINE => Ok(Self::Inline),
            _ => Err(Error::new(
                ErrorCode::InvalidMode,
                format!("parse mode must be {DOCUMENT} or {INLINE}"),
            )),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    InvalidUtf8,
    InvalidRequest,
    InvalidGrammar,
    InvalidRuleOutput,
    InvalidEdit,
    InvalidDocument,
    MissingSyntax,
    InvalidMode,
    NotConfigured,
    ResourceLimit,
    InternalError,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ErrorSpan {
    pub start: u32,
    pub end: u32,
}

// Keep successful operations small even when diagnostics carry several locations.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(transparent)]
pub struct Error(Box<Diagnostic>);

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename = "Error", rename_all = "camelCase", deny_unknown_fields)]
pub struct Diagnostic {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resource: Option<Box<str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actual: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<Box<str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node_path: Option<Box<[u32]>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offset: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<ErrorSpan>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase: Option<ParsePhase>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rule: Option<Box<str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub payload_type: Option<Box<str>>,
}

impl std::ops::Deref for Error {
    type Target = Diagnostic;

    fn deref(&self) -> &Diagnostic {
        &self.0
    }
}

impl std::ops::DerefMut for Error {
    fn deref_mut(&mut self) -> &mut Diagnostic {
        &mut self.0
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for Error {}

impl serde::ser::Error for Error {
    fn custom<T: std::fmt::Display>(message: T) -> Self {
        Self::new(ErrorCode::InvalidDocument, message)
    }
}

impl serde::de::Error for Error {
    fn custom<T: std::fmt::Display>(message: T) -> Self {
        Self::new(ErrorCode::InvalidDocument, message)
    }
}

impl Error {
    pub fn new(code: ErrorCode, message: impl ToString) -> Self {
        Self(Box::new(Diagnostic {
            code,
            message: message.to_string(),
            resource: None,
            limit: None,
            actual: None,
            path: None,
            node_path: None,
            offset: None,
            span: None,
            phase: None,
            rule: None,
            payload_type: None,
        }))
    }

    pub fn limit(resource: &str, limit: usize, actual: Option<usize>) -> Self {
        let Ok(limit) = u32::try_from(limit) else {
            return Self::new(
                ErrorCode::InternalError,
                format!("{resource} limit cannot be represented on the wire"),
            );
        };

        if resource.is_empty() {
            return Self::new(
                ErrorCode::InternalError,
                "resource limit has no resource name",
            );
        }

        let mut error = Self::new(
            ErrorCode::ResourceLimit,
            format!("{resource} limit exceeded"),
        );

        error.resource = Some(resource.into());
        error.limit = Some(limit);
        error.actual = actual.and_then(|n| n.try_into().ok());
        error
    }

    #[must_use]
    pub fn at_node(mut self, indices: &[usize]) -> Self {
        self.path = Some(wire_path(indices));
        self.node_path = indices
            .iter()
            .map(|&n| u32::try_from(n))
            .collect::<Result<_, _>>()
            .ok();
        self
    }

    pub fn request(error: impl ToString) -> Self {
        Self::new(ErrorCode::InvalidRequest, error)
    }

    pub fn document(error: markdown_codec::Error) -> Self {
        if let Some(validation) = error.validation() {
            return Self::validation(validation);
        }

        let mut reply = match &error.kind {
            markdown_codec::ErrorKind::ResourceLimit {
                resource,
                limit,
                actual,
            } => Self::limit(resource, *limit, *actual),
            markdown_codec::ErrorKind::Json(cause) if cause.is_syntax() || cause.is_eof() => {
                Self::request(describe_error(&error))
            }
            _ => Self::new(ErrorCode::InvalidDocument, describe_error(&error)),
        };

        reply.span = error.span.and_then(wire_span);
        reply.at_node(&error.path)
    }

    pub fn encoding(error: markdown_codec::Error, output_limit: usize) -> Self {
        if error.resource() == Some("json_bytes") {
            // A streaming serializer can stop before it knows the total encoded size.
            return Self::limit("output_bytes", output_limit, None);
        }

        let limited = error.resource().is_some();
        let mut reply = Self::document(error);

        if !limited {
            reply.code = ErrorCode::InternalError;
        }

        reply
    }

    pub fn validation(validation: &markdown_ast::ValidationError) -> Self {
        let error = if let (Some(resource), Some(limit)) = (validation.resource(), validation.limit)
        {
            Self::limit(resource, limit, validation.actual)
        } else {
            Self::new(ErrorCode::InvalidDocument, describe_error(validation))
        };

        error.with_validation_location(validation)
    }

    fn with_validation_location(mut self, validation: &markdown_ast::ValidationError) -> Self {
        self.span = validation.span.and_then(wire_span);
        self.payload_type = validation.payload_type.map(Into::into);
        self.at_node(&validation.path)
    }

    pub fn not_configured() -> Self {
        Self::new(ErrorCode::NotConfigured, "operation is not configured")
    }
}

// The wire format has one message string rather than an Error::source chain.
// Render the complete chain here so native wrappers can add context without
// repeating their causes in their own Display implementations.
pub fn describe_error(error: &dyn std::error::Error) -> String {
    let mut message = error.to_string();
    let mut source = error.source();

    while let Some(cause) = source {
        message.push_str(": ");
        message.push_str(&cause.to_string());
        source = cause.source();
    }

    message
}

fn wire_path(indices: &[usize]) -> Box<str> {
    indices
        .iter()
        .fold(String::from("$"), |path, index| {
            format!("{path}.children[{index}]")
        })
        .into_boxed_str()
}

pub fn wire_span(span: markdown_ast::Span) -> Option<ErrorSpan> {
    Some(ErrorSpan {
        start: span.start.try_into().ok()?,
        end: span.end.try_into().ok()?,
    })
}

impl From<markdown_parser::ParseError> for Error {
    fn from(error: markdown_parser::ParseError) -> Self {
        match error {
            ParseError::ResourceLimit {
                resource,
                limit,
                actual,
                validation,
            } => {
                let reply = Self::limit(resource.as_str(), limit, actual);
                match validation {
                    Some(error) => reply.with_validation_location(&error),
                    None => reply,
                }
            }

            ParseError::InvalidRuleOutput {
                phase,
                rule,
                position,
                reason,
            } => {
                let mut reply = Self::new(ErrorCode::InvalidRuleOutput, reason);
                reply.phase = Some(phase);
                reply.rule = rule.map(String::into_boxed_str);
                reply.offset = position.try_into().ok();
                reply
            }

            ParseError::InvalidDocument(validation) => {
                let mut reply = Self::validation(&validation);
                if validation.resource().is_none() {
                    reply.code = ErrorCode::InvalidRuleOutput;
                }
                reply
            }
            error => Self::new(ErrorCode::InternalError, error),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_parser::ParseResource;

    #[cfg(feature = "contracts")]
    #[test]
    fn diagnostic_fields_are_exported_directly_on_error() {
        let schema = schemars::schema_for!(Error);
        let schema = schema.as_value();
        assert_eq!(schema["title"], "Error");

        for field in ["code", "message", "resource", "limit", "actual", "nodePath"] {
            assert!(schema["properties"][field].is_object(), "{field}: {schema}");
        }
    }

    #[test]
    fn parser_limits_use_the_original_budget_and_keep_any_validation_location() {
        let error = Error::from(ParseError::ResourceLimit {
            resource: ParseResource::Work,
            limit: 27,
            actual: Some(29),
            validation: Some(Box::new(markdown_ast::ValidationError {
                kind: markdown_ast::ValidationErrorKind::Nodes,
                path: vec![0, 3],
                span: Some(markdown_ast::Span { start: 2, end: 4 }),
                payload_type: Some("test"),
                payload: None,
                limit: Some(1),
                actual: Some(3),
            })),
        });

        assert!(matches!(error.code, ErrorCode::ResourceLimit));
        assert_eq!(error.resource.as_deref(), Some("work"));
        assert_eq!(error.limit, Some(27));
        assert_eq!(error.actual, Some(29));
        assert_eq!(error.path.as_deref(), Some("$.children[0].children[3]"));
        assert_eq!(error.node_path.as_deref(), Some([0, 3].as_slice()));
        assert_eq!(error.payload_type.as_deref(), Some("test"));
    }

    #[test]
    fn malformed_rule_output_preserves_the_rule_and_original_offset() {
        let error = Error::from(ParseError::InvalidRuleOutput {
            phase: ParsePhase::Inline,
            rule: Some("mention".into()),
            position: 8,
            reason: "invalid range".into(),
        });

        assert!(matches!(error.code, ErrorCode::InvalidRuleOutput));
        assert_eq!(error.phase, Some(ParsePhase::Inline));
        assert_eq!(error.rule.as_deref(), Some("mention"));
        assert_eq!(error.offset, Some(8));
    }

    #[test]
    fn resource_limits_have_a_name_and_representable_threshold() {
        assert!(matches!(
            Error::limit("", 1, None).code,
            ErrorCode::InternalError
        ));
        let error = Error::limit("work", 0, None);
        assert_eq!(error.limit, Some(0));
        assert_eq!(error.actual, None);

        if let Some(large) = (u32::MAX as usize).checked_add(1) {
            assert_eq!(Error::limit("work", 1, Some(large)).actual, None);
            assert!(matches!(
                Error::limit("work", large, None).code,
                ErrorCode::InternalError
            ));
        }
    }
}
