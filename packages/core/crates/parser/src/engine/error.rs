use super::{ParseLimits, ParseResource};
use markdown_ast::ValidationError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "snake_case"))]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
pub enum ParsePhase {
    Block,
    Inline,
    Text,
}

impl ParsePhase {
    pub const ALL: [Self; 3] = [Self::Block, Self::Inline, Self::Text];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Block => "block",
            Self::Inline => "inline",
            Self::Text => "text",
        }
    }
}

impl std::fmt::Display for ParsePhase {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum ParseError {
    ResourceLimit {
        resource: ParseResource,
        limit: usize,
        actual: Option<usize>,
        validation: Option<Box<ValidationError>>,
    },
    /// A plugin broke its parser-output contract. Position is an original
    /// source byte offset, so diagnostics remain useful for normalized views.
    InvalidRuleOutput {
        phase: ParsePhase,
        rule: Option<String>,
        position: usize,
        reason: String,
    },
    /// The final native tree failed a payload or source-structure contract.
    InvalidDocument(ValidationError),
    InternalError,
}

impl ParseError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::ResourceLimit { .. } => "resource_limit",
            Self::InvalidRuleOutput { .. } => "invalid_rule_output",
            Self::InternalError => "internal_error",
            Self::InvalidDocument(error) => error.code(),
        }
    }

    pub fn resource(&self) -> Option<&'static str> {
        match self {
            Self::ResourceLimit { resource, .. } => Some(resource.as_str()),
            Self::InvalidDocument(error) => error.resource(),
            _ => None,
        }
    }

    pub fn validation(&self) -> Option<&ValidationError> {
        match self {
            Self::InvalidDocument(error) => Some(error),
            Self::ResourceLimit { validation, .. } => validation.as_deref(),
            _ => None,
        }
    }

    pub(super) fn limit(
        resource: ParseResource,
        limits: ParseLimits,
        actual: Option<usize>,
    ) -> Self {
        Self::ResourceLimit {
            resource,
            limit: resource.limit(limits),
            actual,
            validation: None,
        }
    }

    pub(super) fn invalid_rule(
        phase: ParsePhase,
        rule: Option<&str>,
        position: usize,
        reason: impl Into<String>,
    ) -> Self {
        Self::InvalidRuleOutput {
            phase,
            rule: rule.map(str::to_owned),
            position,
            reason: reason.into(),
        }
    }

    pub(super) fn at_rule(self, phase: ParsePhase, rule: Option<&str>, position: usize) -> Self {
        match self {
            Self::InternalError => Self::invalid_rule(
                phase,
                rule,
                position,
                "rule used an invalid source range or parser action",
            ),

            error => error,
        }
    }
}

impl std::fmt::Display for ParseError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::ResourceLimit {
                resource, limit, ..
            } => {
                write!(f, "{} limit: {limit}", resource.as_str())
            }

            Self::InvalidRuleOutput {
                phase,
                rule,
                position,
                reason,
            } => {
                let phase = phase.as_str();

                write!(f, "invalid {phase} rule output")?;

                if let Some(rule) = rule {
                    write!(f, " from {rule:?}")?;
                }

                write!(f, " at byte {position}: {reason}")
            }

            Self::InvalidDocument(_) => f.write_str("parsed document failed validation"),
            Self::InternalError => f.write_str("internal parser error"),
        }
    }
}

impl std::error::Error for ParseError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        self.validation().map(|error| error as _)
    }
}

#[cfg(test)]
mod error_tests {
    use super::*;
    use markdown_ast::{Span, ValidationErrorKind};
    use std::error::Error as _;

    #[test]
    fn rule_error_messages_keep_the_rule_phase_and_original_position() {
        let error =
            ParseError::invalid_rule(ParsePhase::Inline, Some("custom"), 5, "match must advance");

        assert_eq!(
            error.to_string(),
            "invalid inline rule output from \"custom\" at byte 5: match must advance"
        );

        assert!(error.source().is_none());
    }

    #[test]
    fn invalid_document_errors_expose_the_original_validation_failure() {
        let error = ParseError::InvalidDocument(ValidationError {
            kind: ValidationErrorKind::InvalidSpan,
            path: vec![0],
            span: Some(Span { start: 1, end: 3 }),
            payload_type: Some("text"),
            payload: None,
            limit: None,
            actual: None,
        });

        let ParseError::InvalidDocument(validation) = &error else {
            panic!("expected an invalid document error");
        };

        let source = error.source().unwrap();

        assert!(std::ptr::eq(
            source.downcast_ref::<ValidationError>().unwrap(),
            validation
        ));

        let report = format!("{error}: {source}");

        assert_eq!(report.matches("invalid span").count(), 1);
        assert!(report.contains("children[0]"));
    }
}
