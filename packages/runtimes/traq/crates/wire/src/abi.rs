pub(crate) use markdown_runtime_wire::projection::DocumentOutput;
use markdown_runtime_wire::{Error, ErrorCode, describe_error, wire_span};
use traq_markdown_processing::{
    extraction::MessageExtractorOptions, rendering::PlainTextRendererOptions,
};

#[derive(serde::Serialize)]
pub struct SourceTextLayout {
    pub kind: &'static str,
    pub field: &'static str,
}

pub const SOURCE_TEXT_LAYOUT: SourceTextLayout = SourceTextLayout {
    kind: "commonmark.text",
    field: "value",
};

#[derive(serde::Deserialize, serde::Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(deny_unknown_fields)]
pub struct ParserOptions {
    pub(crate) document: DocumentOutput,
    pub(crate) jobs: Vec<DocumentProjection>,
}

#[derive(serde::Deserialize, serde::Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(deny_unknown_fields)]
pub struct ProcessorOptions {
    pub(crate) jobs: Vec<DocumentProjection>,
}

#[cfg(feature = "contracts")]
pub struct ProjectionContract {
    pub kind: &'static str,
    pub options: Option<&'static str>,
    pub result: &'static str,
}

// The request tag and the projected response must agree for both entry points.
macro_rules! projections {
    (
        responses { $($response:ident($payload:ty)),+ $(,)? }
        $($variant:ident $(($options:ident))? => $kind:literal, $result:ident;)+
    ) => {
        #[cfg(any(feature = "runtime", feature = "contracts"))]
        mod response {
            $(pub(super) type $response = $payload;)+
        }

        #[cfg(feature = "runtime")]
        #[derive(serde::Serialize)]
        #[serde(untagged)]
        pub(crate) enum ProjectionResult {
            $($variant(response::$result),)+
        }

        #[cfg(feature = "contracts")]
        pub fn register_projection_schemas(
            parser: &mut markdown_contract_export::ParserContract,
        ) -> markdown_contract_export::Result<()> {
            $($(parser.request::<$options>(stringify!($options))?;)?)+
            $(parser.response::<response::$response>(stringify!($response))?;)+
            Ok(())
        }

        #[derive(Clone, PartialEq, Eq, Hash, serde::Deserialize, serde::Serialize)]
        #[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
        #[serde(tag = "kind", content = "options", deny_unknown_fields)]
        pub(crate) enum DocumentProjection {
            $(#[serde(rename = $kind)] $variant $(($options))?,)+
        }

        #[cfg(feature = "contracts")]
        pub const PROJECTIONS: &[ProjectionContract] = &[
            $(ProjectionContract {
                kind: $kind,
                options: projections!(@options $($options)?),
                result: stringify!($result),
            },)+
        ];
    };
    (@options $options:ident) => { Some(stringify!($options)) };
    (@options) => { None };
}

projections! {
    responses {
        MessageExtraction(Box<traq_markdown_processing::extraction::MessageExtraction>),
        ReferenceEmbeddingPlan(crate::ReferenceEmbeddingPlan),
        Text(String),
    }

    Extract(MessageExtractorOptions) => "extract", MessageExtraction;
    PlainText(PlainTextRendererOptions) => "plainText", Text;
    PlanReferenceEmbedding => "planReferenceEmbedding", ReferenceEmbeddingPlan;
    UnembedReferences => "unembedReferences", Text;
}

pub fn processing_error(error: traq_markdown_processing::Error) -> Error {
    if let Some(validation) = error.validation() {
        return Error::validation(validation);
    }

    if let Some((resource, limit, actual)) = error.resource_limit() {
        return Error::limit(resource, limit, actual);
    }

    let code = match error.category() {
        traq_markdown_processing::ErrorCategory::InvalidDocument => ErrorCode::InvalidDocument,
        traq_markdown_processing::ErrorCategory::InvalidEdit => ErrorCode::InvalidEdit,
        _ => ErrorCode::InternalError,
    };

    let mut reply = Error::new(code, describe_error(&error));

    match error {
        traq_markdown_processing::Error::InvalidEdit { span }
        | traq_markdown_processing::Error::OverlappingEdits { span, .. }
        | traq_markdown_processing::Error::Source(
            markdown_ast::SourceError::InvalidSpan { span }
            | markdown_ast::SourceError::OverlappingEdits { span, .. },
        ) => reply.span = wire_span(span),

        _ => {}
    }

    reply
}

#[cfg(test)]
mod tests {
    use super::{Error, ErrorCode, processing_error};
    use markdown_ast::{Span, ValidationError, ValidationErrorKind};

    #[test]
    fn validation_context_survives_codec_and_processing_boundaries() {
        let validation = ValidationError {
            kind: ValidationErrorKind::InvalidNode,
            path: vec![1, 2],
            span: Some(Span { start: 3, end: 7 }),
            payload_type: Some("example::Heading"),
            payload: None,
            limit: None,
            actual: None,
        };

        for error in [
            Error::validation(&validation),
            Error::document(validation.clone().into()),
            processing_error(validation.into()),
        ] {
            let wire = serde_json::to_value(error).unwrap();

            assert_eq!(wire["code"], "invalid_document");
            assert_eq!(wire["payloadType"], "example::Heading");
            assert_eq!(wire["path"], "$.children[1].children[2]");
            assert_eq!(wire["nodePath"], serde_json::json!([1, 2]));
            assert_eq!(wire["span"], serde_json::json!({"start": 3, "end": 7}));
        }
    }

    #[test]
    fn processing_preserves_renderer_limits_and_edit_locations() {
        let error = processing_error(
            markdown_renderer::Error::ResourceLimit {
                resource: "work_bytes",
                limit: 7,
                actual: Some(9),
            }
            .into(),
        );

        assert!(matches!(error.code, ErrorCode::ResourceLimit));
        assert_eq!(error.resource.as_deref(), Some("work_bytes"));
        assert_eq!(error.limit, Some(7));
        assert_eq!(error.actual, Some(9));

        let error = processing_error(traq_markdown_processing::Error::InvalidEdit {
            span: Span { start: 4, end: 9 },
        });

        assert!(matches!(error.code, ErrorCode::InvalidEdit));
        let span = error.span.as_ref().unwrap();
        assert_eq!((span.start, span.end), (4, 9));
    }

    #[test]
    fn wire_messages_preserve_each_cause_once() {
        let json_error = serde_json::from_str::<serde_json::Value>("{").unwrap_err();
        let json_message = json_error.to_string();
        let reply = Error::document(json_error.into());

        assert!(matches!(reply.code, ErrorCode::InvalidRequest));
        assert_eq!(reply.message.matches(&json_message).count(), 1);
        assert!(reply.message.ends_with(&json_message));
        assert_ne!(reply.message, json_message);

        let shape_error = serde_json::from_str::<bool>("42").unwrap_err();
        let reply = Error::document(shape_error.into());
        assert!(matches!(reply.code, ErrorCode::InvalidDocument));

        let handler = markdown_renderer::Error::Handler {
            message: "custom handler detail".into(),
        };

        let reply = processing_error(handler.into());

        assert!(matches!(reply.code, ErrorCode::InternalError));
        assert_eq!(reply.message.matches("custom handler detail").count(), 1);
        assert!(reply.message.contains(": "));
    }
}
