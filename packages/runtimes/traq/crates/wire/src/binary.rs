//! TFMB documents and TFMR replies share one preorder index for nodes and source facts.
mod layout;
mod payload;
mod syntax;

use crate::limits::{MAX_INPUT, MAX_OUTPUT};
use layout::{ElementBudget, KINDS};
use markdown_ast::{Document, ValidationLimits};
use markdown_runtime_frame::reply;
pub use markdown_runtime_frame::{Layout, MAGIC, REPLY_MAGIC};
use markdown_runtime_wire::{
    Error, ErrorCode,
    document::{self, Writer},
};
use traq_markdown_grammar::ParsedSyntax;

type Result<T> = std::result::Result<T, Error>;

pub fn layout() -> &'static [(String, Layout)] {
    KINDS.as_slice()
}

fn invalid() -> Error {
    Error::new(ErrorCode::InvalidDocument, "invalid binary document")
}

struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8]> {
        let (head, tail) = self.0.split_at_checked(n).ok_or_else(invalid)?;
        self.0 = tail;
        Ok(head)
    }

    fn boolean(&mut self) -> Result<bool> {
        match self.take(1)?[0] {
            0 => Ok(false),
            1 => Ok(true),
            _ => Err(invalid()),
        }
    }

    fn var(&mut self) -> Result<u32> {
        let mut n = 0;

        for shift in (0..=28).step_by(7) {
            let b = self.take(1)?[0];

            if (shift == 28 && b > 15) || (shift != 0 && b == 0) {
                return Err(invalid());
            }

            n |= u32::from(b & 127) << shift;

            if b < 128 {
                return Ok(n);
            }
        }

        Err(invalid())
    }

    fn string(&mut self) -> Result<&'a str> {
        let n = self.var()? as usize;
        std::str::from_utf8(self.take(n)?).map_err(|_| invalid())
    }
}

/// The caller may supply the original source separately for a parse response.
pub fn encode(document: &Document, include_source: bool) -> Result<Vec<u8>> {
    let mut out = Writer::new(MAX_OUTPUT);
    document::write(&mut out, document, include_source, payload::encode)?;

    Ok(out.into_bytes())
}

pub(super) enum ReplyDocument<'a> {
    Plain(&'a Document),
    WithSyntax(&'a ParsedSyntax),
}

pub fn encode_with_syntax(parsed: &ParsedSyntax, include_source: bool) -> Result<Vec<u8>> {
    encode_reply(
        Some(ReplyDocument::WithSyntax(parsed)),
        include_source,
        |_| Ok(()),
    )
}

pub(super) fn encode_projections<T: serde::Serialize>(
    document: Option<ReplyDocument<'_>>,
    results: impl IntoIterator<Item = Result<T>>,
) -> Result<Vec<u8>> {
    encode_array(document, results, |out, result| out.json(&result))
}

/// Each consumer's first slot supplies the serialized bytes for its later slots.
pub(super) fn encode_repeated<T: serde::Serialize>(
    document: Option<ReplyDocument<'_>>,
    slots: &[usize],
    mut project: impl FnMut(usize) -> Result<T>,
) -> Result<Vec<u8>> {
    let mut encoded: Vec<std::ops::Range<usize>> = Vec::new();

    enum Slot<T> {
        First(T),
        Repeated(usize),
    }

    let mut next = 0;
    let results = slots.iter().map(|&slot| {
        if slot < next {
            return Ok(Slot::Repeated(slot));
        }

        debug_assert_eq!(slot, next);
        next += 1;
        project(slot).map(Slot::First)
    });

    encode_array(document, results, |out, result| {
        let value = match result {
            Slot::First(value) => value,
            Slot::Repeated(slot) => return out.repeat(encoded[slot].clone()),
        };

        let start = out.as_slice().len();
        out.json(&value)?;
        encoded.push(start..out.as_slice().len());
        Ok(())
    })
}

fn encode_array<T>(
    document: Option<ReplyDocument<'_>>,
    slots: impl IntoIterator<Item = Result<T>>,
    mut write: impl FnMut(&mut Writer, T) -> Result<()>,
) -> Result<Vec<u8>> {
    encode_reply(document, true, |out| {
        out.byte(b'[')?;

        for (index, slot) in slots.into_iter().enumerate() {
            let slot = slot?;

            if index > 0 {
                out.byte(b',')?;
            }

            write(out, slot)?;
        }

        out.byte(b']')
    })
}

fn encode_reply(
    document: Option<ReplyDocument<'_>>,
    include_source: bool,
    write_results: impl FnOnce(&mut Writer) -> Result<()>,
) -> Result<Vec<u8>> {
    let mut out = Writer::new(MAX_OUTPUT);
    out.bytes(&[0; reply::SIZE])?;
    reply::MAGIC.put_bytes(out.as_mut_slice(), *REPLY_MAGIC);

    let syntax = match document {
        None => None,
        Some(ReplyDocument::Plain(document)) => {
            document::write(&mut out, document, include_source, payload::encode)?;
            None
        }
        Some(ReplyDocument::WithSyntax(parsed)) => {
            document::write(&mut out, parsed.document(), include_source, payload::encode)?;
            Some(parsed)
        }
    };
    let document_end = out.as_slice().len();

    if let Some(parsed) = syntax {
        syntax::write(&mut out, parsed)?;
    }

    let syntax_end = out.as_slice().len();
    write_results(&mut out)?;
    let results_end = out.as_slice().len();

    reply::DOCUMENT.put(out.as_mut_slice(), document_end - reply::SIZE);
    reply::SYNTAX.put(out.as_mut_slice(), syntax_end - document_end);
    reply::RESULTS.put(out.as_mut_slice(), results_end - syntax_end);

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
    use markdown_runtime_frame::{
        EXTERNAL_SOURCE, header, header::SIZE as HEADER, record, record::SIZE as RECORD,
    };
    use traq_markdown_grammar::presets;

    #[test]
    fn decode_preserves_node_limits_and_nested_record_locations() {
        let document = presets::traq::v1::parser().parse("**text**").unwrap();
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
    fn rejects_truncation_and_inconsistent_topology() {
        let doc = presets::traq::v1::parser()
            .parse("**日😀** :stamp:")
            .unwrap();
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
        let parsed = presets::traq::v1::parser()
            .parse_with_syntax("**a**")
            .unwrap();
        let doc = parsed.document();

        assert!(decode(&encode(doc, false).unwrap()).is_err());
        assert!(decode(&encode_with_syntax(&parsed, true).unwrap()).is_err());
        let reply = encode_projections(Some(ReplyDocument::Plain(doc)), [Ok("result")]).unwrap();
        assert!(decode(&reply).is_err());
    }

    #[test]
    fn syntax_replies_preserve_the_callers_source_policy() {
        let parsed = presets::traq::v1::parser()
            .parse_inline_with_syntax("**文**")
            .unwrap();

        for include_source in [false, true] {
            let document = encode(parsed.document(), include_source).unwrap();
            let bytes = encode_with_syntax(&parsed, include_source).unwrap();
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
