//! Bind the traQ node catalog to the shared TFMB and TFMR codecs.
mod payload;

use crate::limits::{MAX_INPUT, MAX_OUTPUT};
use markdown_ast::{Document, ValidationLimits};
pub use markdown_runtime_frame::{Layout, MAGIC, REPLY_MAGIC};
use markdown_runtime_wire::{
    Error,
    binary::{ElementBudget, ReplyEncoder, Writer},
    document,
};
use std::sync::LazyLock;

type Result<T> = std::result::Result<T, Error>;

pub const REPLIES: ReplyEncoder = ReplyEncoder {
    max_output: MAX_OUTPUT,
    encode_payload: payload::encode,
};

static KINDS: LazyLock<Vec<(String, Layout)>> = LazyLock::new(|| {
    serde_json::from_str(include_str!(concat!(
        env!("OUT_DIR"),
        "/payload-layout.json"
    )))
    .expect("validated AST layout")
});

pub fn layout() -> &'static [(String, Layout)] {
    KINDS.as_slice()
}

/// The caller may supply the original source separately for a parse response.
pub fn encode(document: &Document, include_source: bool) -> Result<Vec<u8>> {
    let mut out = Writer::new(MAX_OUTPUT);
    document::write(&mut out, document, include_source, payload::encode)?;

    Ok(out.into_bytes())
}

pub fn decode(bytes: &[u8]) -> Result<Document> {
    let mut elements = ElementBudget::new(ValidationLimits::default().payload_bytes);

    document::decode(bytes, MAX_INPUT, |kind, payload| {
        payload::decode(kind, payload, &mut elements)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_runtime_frame::reply;
    use markdown_runtime_frame::{
        EXTERNAL_SOURCE, header, header::SIZE as HEADER, record, record::SIZE as RECORD,
    };
    use markdown_runtime_wire::binary::ReplyDocument;
    use traq_markdown_grammar::Preset;

    #[test]
    fn decode_preserves_node_limits_and_nested_record_locations() {
        let document = Preset::TraqV1.parser().parse("**text**").unwrap();
        let mut bytes = encode(&document, true).unwrap();
        record::KIND.put(&mut bytes[HEADER + RECORD..], u16::MAX);
        let error = decode(&bytes).unwrap_err();
        assert_eq!(error.node_path.as_deref(), Some([0, 0].as_slice()));
        assert_eq!(error.path.as_deref(), Some("$.children[0].children[0]"));

        let nodes = ValidationLimits::default().nodes;
        header::COUNT.put(&mut bytes, nodes + 1);
        let error = decode(&bytes).unwrap_err();
        assert_eq!(error.resource.as_deref(), Some("nodes"));
        assert_eq!(error.limit, Some(nodes as u32));
        assert_eq!(error.actual, Some(nodes as u32 + 1));
    }

    #[test]
    fn invalid_heading_level_keeps_its_node_location() {
        let document = Preset::TraqV1.parser().parse("# title").unwrap();
        let mut bytes = encode(&document, true).unwrap();

        // The first record carries a single ULEB128 level. Seven still fits the layout.
        let payload = HEADER + RECORD * document.node_count();
        assert_eq!(bytes[payload], 1);
        bytes[payload] = 7;

        let error = decode(&bytes).unwrap_err();
        assert_eq!(error.node_path.as_deref(), Some([0].as_slice()));
        assert_eq!(error.path.as_deref(), Some("$.children[0]"));
    }

    #[test]
    fn rejects_truncation_and_inconsistent_topology() {
        let doc = Preset::TraqV1.parser().parse("**日😀** :stamp:").unwrap();
        let bytes = encode(&doc, true).unwrap();
        assert_eq!(decode(&bytes).unwrap(), doc);

        for length in 0..bytes.len() {
            assert!(decode(&bytes[..length]).is_err());
        }

        for at in [
            header::MAGIC.offset(),
            header::COUNT.offset(),
            header::PAYLOAD.offset(),
            header::SOURCE.offset(),
            HEADER + record::KIND.offset(),
            HEADER + record::PARENT.offset(),
            HEADER + record::END.offset(),
            HEADER + record::FLAGS.offset(),
            HEADER + record::START_BYTE.offset(),
            HEADER + record::END_BYTE.offset(),
            HEADER + record::OFFSET.offset(),
            HEADER + RECORD + record::PARENT.offset(),
        ] {
            let mut broken = bytes.clone();
            broken[at] ^= 0xff;
            assert!(decode(&broken).is_err(), "offset {at}");
        }

        let mut trailing = bytes;
        trailing.push(0);
        assert!(decode(&trailing).is_err());
    }

    #[test]
    fn response_sections_cannot_be_submitted_as_a_document() {
        let parsed = Preset::TraqV1.parser().parse_with_syntax("**a**").unwrap();
        let doc = parsed.document();

        assert!(decode(&encode(doc, false).unwrap()).is_err());
        assert!(decode(&REPLIES.encode_with_syntax(&parsed, true).unwrap()).is_err());
        let reply = REPLIES
            .encode_projections(Some(ReplyDocument::Plain(doc)), [Ok("result")])
            .unwrap();
        assert!(decode(&reply).is_err());
    }

    #[test]
    fn syntax_replies_preserve_the_callers_source_policy() {
        let parsed = Preset::TraqV1
            .parser()
            .parse_inline_with_syntax("**文**")
            .unwrap();

        for include_source in [false, true] {
            let document = encode(parsed.document(), include_source).unwrap();
            let bytes = REPLIES.encode_with_syntax(&parsed, include_source).unwrap();
            let end = reply::SIZE + document.len();

            assert!(bytes.starts_with(REPLY_MAGIC));
            assert_eq!(reply::DOCUMENT.get(&bytes), document.len());
            assert_eq!(&bytes[reply::SIZE..end], document);
            assert_eq!(reply::SYNTAX.get(&bytes), bytes.len() - end);
            assert!(bytes.len() > end);
            assert_eq!(reply::RESULTS.get(&bytes), 0);
            assert_eq!(
                header::SOURCE.get(&document),
                if include_source {
                    parsed.document().source().len()
                } else {
                    EXTERNAL_SOURCE
                }
            );
        }
    }
}
