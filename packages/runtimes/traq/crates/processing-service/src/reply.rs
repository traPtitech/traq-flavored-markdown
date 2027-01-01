use crate::limits::MAX_OUTPUT;
use markdown_runtime_wire::{Error, ErrorCode};
use serde::{Serialize, ser::SerializeMap};

pub fn source(input: &[u8]) -> Result<&str, Error> {
    std::str::from_utf8(input).map_err(|invalid| {
        let mut error = Error::new(ErrorCode::InvalidUtf8, "input is not valid UTF-8");
        error.offset = Some(invalid.valid_up_to() as u32);
        error
    })
}

#[derive(Default)]
pub struct Output {
    bytes: Vec<u8>,
}

impl Output {
    pub const fn new() -> Self {
        Self { bytes: Vec::new() }
    }

    pub fn as_bytes(&self) -> &[u8] {
        &self.bytes
    }

    pub fn into_bytes(self) -> Vec<u8> {
        self.bytes
    }

    pub fn clear(&mut self) {
        self.bytes.clear();
    }

    pub fn reply_binary(&mut self, data: Result<Vec<u8>, Error>) {
        match data {
            Ok(bytes) => self.bytes = bytes,
            Err(error) => {
                self.reply::<()>(&Err(error));
            }
        }
    }

    pub fn reply_document(
        &mut self,
        result: Result<markdown_ast::Document, Error>,
        include_source: bool,
    ) {
        self.reply_binary(result.and_then(|doc| crate::binary::encode(&doc, include_source)));
    }

    pub fn reply_with_syntax(
        &mut self,
        result: Result<traq_markdown_grammar::ParsedSyntax, Error>,
        include_source: bool,
    ) {
        self.reply_binary(
            result.and_then(|parsed| {
                crate::binary::REPLIES.encode_with_syntax(&parsed, include_source)
            }),
        );
    }

    pub fn reply<T: Serialize>(&mut self, result: &Result<T, Error>) -> bool {
        self.bytes.clear();

        match markdown_codec::write_json(&mut self.bytes, &Reply(result), MAX_OUTPUT) {
            Ok(()) => true,

            Err(error) => {
                self.bytes.clear();

                // The fallback has bounded, static text even for custom serializers.
                let error = if error.resource() == Some("json_bytes") {
                    Error::limit("output_bytes", MAX_OUTPUT, None)
                } else {
                    Error::new(ErrorCode::InternalError, "response serialization failed")
                };

                let fallback = Err::<(), _>(error);

                if markdown_codec::write_json(&mut self.bytes, &Reply(&fallback), MAX_OUTPUT)
                    .is_err()
                {
                    self.bytes.clear();
                }

                false
            }
        }
    }
}

struct Reply<'a, T>(&'a Result<T, Error>);

impl<T: Serialize> Serialize for Reply<'_, T> {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(1))?;

        match self.0 {
            Ok(value) => map.serialize_entry("ok", value)?,
            Err(error) => map.serialize_entry("error", error)?,
        }

        map.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn replies_have_one_typed_outcome_and_bounded_output() {
        let mut io = Output::default();

        assert!(io.reply(&Ok("text")));

        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&io.bytes).unwrap(),
            json!({"ok":"text"})
        );

        assert!(io.reply::<()>(&Err(Error::not_configured())));

        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&io.bytes).unwrap()["error"]["code"],
            "not_configured"
        );

        assert!(!io.reply(&Ok("x".repeat(MAX_OUTPUT))));
        let reply: serde_json::Value = serde_json::from_slice(&io.bytes).unwrap();

        assert_eq!(reply["error"]["resource"], "output_bytes");
        assert_eq!(reply["error"]["limit"], MAX_OUTPUT);
        assert!(reply["error"].get("actual").is_none());
        assert!(reply["error"]["message"].is_string());
        assert!(io.bytes.len() <= MAX_OUTPUT);
    }

    #[test]
    fn projection_budget_includes_document_and_syntax_and_discards_partial_output() {
        use crate::binary::REPLIES;
        use markdown_runtime_wire::binary::ReplyDocument;

        let parsed = traq_markdown_grammar::Preset::TraqV1
            .parser()
            .parse_with_syntax("**a**")
            .unwrap();
        let frame = || Some(ReplyDocument::WithSyntax(&parsed));
        let prefix = REPLIES.encode_with_syntax(&parsed, true).unwrap().len();
        let mut io = Output::default();
        let mut value = "x".repeat(MAX_OUTPUT - prefix - br#"[""]"#.len());

        io.reply_binary(REPLIES.encode_projections(frame(), [Ok(&value)]));
        assert_eq!(io.bytes.len(), MAX_OUTPUT);
        assert_eq!(
            serde_json::from_slice::<Vec<&str>>(&io.bytes[prefix..]).unwrap(),
            [value.as_str()]
        );

        for _ in 0..2 {
            value.push('x');
            io.reply_binary(REPLIES.encode_projections(frame(), [Ok(&value)]));
            let reply: serde_json::Value = serde_json::from_slice(&io.bytes).unwrap();

            assert_eq!(reply["error"]["resource"], "output_bytes");
            assert_eq!(reply["error"]["limit"], MAX_OUTPUT);
        }

        io.reply_binary(
            REPLIES.encode_projections(frame(), [Ok("first"), Err(Error::request("invalid job"))]),
        );
        let reply: serde_json::Value = serde_json::from_slice(&io.bytes).unwrap();

        assert_eq!(reply["error"]["message"], "invalid job");
        assert!(reply.get("ok").is_none());
    }

    #[test]
    fn invalid_utf8_retains_its_byte_offset() {
        let error = source(&[b'a', 0xff]).unwrap_err();

        assert!(matches!(error.code, ErrorCode::InvalidUtf8));
        assert_eq!(error.offset, Some(1));
    }

    #[test]
    fn serialization_failures_are_not_reported_as_resource_limits() {
        struct Broken;

        impl Serialize for Broken {
            fn serialize<S: serde::Serializer>(&self, _: S) -> Result<S::Ok, S::Error> {
                Err(serde::ser::Error::custom("broken payload serializer"))
            }
        }

        let mut io = Output::default();

        assert!(!io.reply(&Ok(Broken)));
        let reply: serde_json::Value = serde_json::from_slice(&io.bytes).unwrap();

        assert_eq!(reply["error"]["code"], "internal_error");
        assert!(reply["error"].get("resource").is_none());
    }

    #[test]
    fn parsed_documents_reuse_the_validated_owner() {
        let parser = traq_markdown_grammar::Preset::TraqV1.parser();
        let result = parser.parse("\u{feff}é\r\n\0😀").map_err(Error::from);
        let mut io = Output::default();
        io.reply_document(result, true);

        assert_eq!(
            crate::binary::decode(&io.bytes).unwrap().source(),
            "\u{feff}é\r\n\0😀"
        );
    }
}
