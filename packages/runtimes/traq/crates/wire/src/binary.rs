//! binary documents share one preorder index for nodes, payloads and source facts.
mod layout;
pub use layout::Layout;
mod syntax;

use crate::{
    limits::{MAX_INPUT, MAX_OUTPUT},
    nodes::codec,
};
use layout::KINDS;
use markdown_ast::{AnyPayload, Document, DocumentBuilder, NodeInput, Span, ValidationLimits};
use markdown_commonmark_contracts::Text;
use markdown_runtime_wire::{Error, ErrorCode};
use std::sync::LazyLock;

pub use crate::generated_frame::MAGIC;
use crate::generated_frame::{
    EXTERNAL_SOURCE, ROOT, SOURCE_TEXT, header, header::SIZE as HEADER, record,
    record::SIZE as RECORD,
};

type Result<T> = std::result::Result<T, Error>;

#[derive(serde::Serialize)]
pub struct SourceTextLayout {
    pub kind: &'static str,
    pub field: &'static str,
}

pub const SOURCE_TEXT_LAYOUT: SourceTextLayout = SourceTextLayout {
    kind: "commonmark.text",
    field: "value",
};

pub fn layout() -> &'static [(String, Layout)] {
    LazyLock::force(&KINDS).as_slice()
}

fn invalid() -> Error {
    Error::new(ErrorCode::InvalidDocument, "invalid binary document")
}

struct Writer(Vec<u8>);

impl Writer {
    fn bytes(&mut self, bytes: &[u8]) -> Result<()> {
        if bytes.len() > MAX_OUTPUT - self.0.len() {
            return Err(Error::limit("output_bytes"));
        }

        self.0.extend_from_slice(bytes);
        Ok(())
    }

    fn byte(&mut self, byte: u8) -> Result<()> {
        self.bytes(&[byte])
    }

    fn count(&mut self, n: usize) -> Result<()> {
        self.var(u32::try_from(n).map_err(|_| invalid())?)
    }

    fn var(&mut self, mut n: u32) -> Result<()> {
        while n >= 128 {
            self.byte(n as u8 | 128)?;
            n >>= 7;
        }

        self.byte(n as u8)
    }

    fn string(&mut self, value: &str) -> Result<()> {
        self.count(value.len())?;
        self.bytes(value.as_bytes())
    }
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

// The caller bounds the complete header or record before reading individual fields.
pub(crate) struct Field<const N: usize>(pub(crate) usize);

impl Field<2> {
    fn get(self, bytes: &[u8]) -> u16 {
        u16::from_le_bytes(bytes[self.0..self.0 + 2].try_into().unwrap())
    }

    fn put(self, bytes: &mut [u8], value: u16) {
        bytes[self.0..self.0 + 2].copy_from_slice(&value.to_le_bytes());
    }
}

impl Field<4> {
    fn get(self, bytes: &[u8]) -> usize {
        u32::from_le_bytes(bytes[self.0..self.0 + 4].try_into().unwrap()) as usize
    }

    fn put(self, bytes: &mut [u8], value: usize) {
        bytes[self.0..self.0 + 4].copy_from_slice(&(value as u32).to_le_bytes());
    }
}

/// The caller may supply the original source separately for a parse response.
pub fn encode(document: &Document, results: &[u8], include_source: bool) -> Result<Vec<u8>> {
    encode_frame(document, None, results, include_source)
}

pub fn encode_with_syntax(
    parsed: &traq_markdown_grammar::ParsedSyntax,
    include_source: bool,
) -> Result<Vec<u8>> {
    encode_frame(parsed.document(), Some(parsed), &[], include_source)
}

fn encode_frame(
    document: &Document,
    syntax: Option<&traq_markdown_grammar::ParsedSyntax>,
    results: &[u8],
    include_source: bool,
) -> Result<Vec<u8>> {
    document
        .check_limits(ValidationLimits::default())
        .map_err(|e| Error::validation(&e))?;

    let count = document.node_count();
    let base = HEADER + count * RECORD;
    let mut out = Writer(vec![0; base]);
    header::MAGIC.put(&mut out.0, u32::from_le_bytes(*MAGIC) as usize);
    header::COUNT.put(&mut out.0, count);

    for node in document.nodes() {
        let (name, data) = codec()
            .payload_for_encoding(node.data())
            .ok_or_else(invalid)?;
        let kind = KINDS
            .binary_search_by(|(key, _)| key.as_str().cmp(name))
            .map_err(|_| invalid())?;
        let layout = &KINDS[kind].1;
        let span = node.span();
        let parent = node.parent().map_or(ROOT, |n| n.id().index() as u16);
        let offset = out.0.len() - base;
        let mut flags = 0;

        if let Some(text) = node.payload::<Text>() {
            if document.source()[span.start..span.end] == text.value {
                flags = SOURCE_TEXT;
            } else {
                out.string(&text.value)?;
            }
        } else if !layout.empty() {
            layout.write(
                &mut out,
                &serde_json::to_value(data).map_err(|_| invalid())?,
            )?;
        }

        let record = &mut out.0[HEADER + RECORD * node.id().index()..];
        record::KIND.put(record, kind as u16);
        record::PARENT.put(record, parent);
        record::END.put(record, node.subtree_end() as u16);
        record::FLAGS.put(record, flags);
        record::START_BYTE.put(record, span.start);
        record::END_BYTE.put(record, span.end);
        record::OFFSET.put(record, offset);
    }

    let payload_end = out.0.len();
    header::PAYLOAD.put(&mut out.0, payload_end - base);

    if let Some(syntax) = syntax {
        syntax::write(&mut out, syntax)?;
    }

    let syntax_len = out.0.len() - payload_end;
    header::SYNTAX.put(&mut out.0, syntax_len);
    let source = document.source().as_bytes();
    header::SOURCE.put(
        &mut out.0,
        if include_source {
            source.len()
        } else {
            EXTERNAL_SOURCE
        },
    );
    header::RESULTS.put(&mut out.0, results.len());

    if include_source {
        out.bytes(source)?;
    }

    out.bytes(results)?;
    Ok(out.0)
}

fn payload(
    record: &[u8],
    source: &str,
    span: Span,
    bytes: &[u8],
    remaining_elements: &mut usize,
) -> Result<AnyPayload> {
    let (name, layout) = KINDS
        .get(record::KIND.get(record) as usize)
        .ok_or_else(invalid)?;
    let mut input = Reader(bytes);
    let data = match record::FLAGS.get(record) {
        0 if name == SOURCE_TEXT_LAYOUT.kind => AnyPayload::new(Text {
            value: input.string()?.to_owned(),
        }),
        0 => codec()
            .decode_payload(name, layout.read(&mut input, remaining_elements)?)
            .map_err(Error::document)?,
        SOURCE_TEXT if name == SOURCE_TEXT_LAYOUT.kind => AnyPayload::new(Text {
            value: source
                .get(span.start..span.end)
                .ok_or_else(invalid)?
                .to_owned(),
        }),
        _ => return Err(invalid()),
    };

    if !input.0.is_empty() {
        return Err(invalid());
    }

    Ok(data)
}

/// Only standalone documents (with source and without response sections) are consumer inputs.
pub fn decode(bytes: &[u8]) -> Result<Document> {
    if bytes.len() > MAX_INPUT {
        return Err(Error::limit("input_bytes"));
    }

    let mut input = Reader(bytes);
    let header = input.take(HEADER)?;

    if header::MAGIC.get(header) != u32::from_le_bytes(*MAGIC) as usize
        || header::SYNTAX.get(header) != 0
        || header::RESULTS.get(header) != 0
    {
        return Err(invalid());
    }

    let limits = ValidationLimits::default();
    let count = header::COUNT.get(header);

    if count > limits.nodes {
        return Err(Error::limit("nodes"));
    }

    let records = input.take(count * RECORD)?;
    let payloads = input.take(header::PAYLOAD.get(header))?;
    let source =
        std::str::from_utf8(input.take(header::SOURCE.get(header))?).map_err(|_| invalid())?;

    if source.len() > limits.source_bytes {
        return Err(Error::limit("source_bytes"));
    }

    if !input.0.is_empty() || (count == 0 && !payloads.is_empty()) {
        return Err(invalid());
    }

    struct Frame {
        index: u16,
        end: usize,
        span: Span,
        data: AnyPayload,
        children: Vec<NodeInput>,
    }

    let mut builder = DocumentBuilder::new(source);
    let mut stack: Vec<Frame> = Vec::new();
    let mut offset = 0;
    let mut total = 0usize;
    let mut remaining_elements = limits.payload_bytes;

    for (i, record) in records.as_chunks::<RECORD>().0.iter().enumerate() {
        let parent = stack.last().map_or(ROOT, |p| p.index);
        let end = record::END.get(record) as usize;

        if record::PARENT.get(record) != parent
            || end <= i
            || end > stack.last().map_or(count, |p| p.end)
            || record::OFFSET.get(record) != offset
        {
            return Err(invalid());
        }

        if stack.len() >= limits.depth {
            return Err(Error::limit("depth"));
        }

        let span = Span {
            start: record::START_BYTE.get(record),
            end: record::END_BYTE.get(record),
        };

        let next = if i + 1 == count {
            payloads.len()
        } else {
            record::OFFSET.get(&records[(i + 1) * RECORD..])
        };

        let data = payload(
            record,
            source,
            span,
            payloads.get(offset..next).ok_or_else(invalid)?,
            &mut remaining_elements,
        )?;

        offset = next;
        total = total
            .checked_add(data.payload_bytes())
            .filter(|n| *n <= limits.payload_bytes)
            .ok_or_else(|| Error::limit("payload_bytes"))?;

        stack.push(Frame {
            index: i as u16,
            end,
            span,
            data,
            children: vec![],
        });

        while stack.last().is_some_and(|frame| frame.end == i + 1) {
            let frame = stack.pop().unwrap();
            let node = NodeInput::new(frame.span, frame.data, frame.children);

            if let Some(parent) = stack.last_mut() {
                parent.children.push(node);
            } else {
                builder.push(node);
            }
        }
    }

    builder
        .finish_with_limits(limits)
        .map_err(|e| Error::validation(&e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use traq_markdown_grammar::presets;

    #[test]
    fn rejects_truncation_and_inconsistent_topology() {
        let doc = presets::traq::v1::parser()
            .parse("**日😀** :stamp:")
            .unwrap();
        let bytes = encode(&doc, &[], true).unwrap();
        assert_eq!(decode(&bytes).unwrap(), doc);

        for length in 0..bytes.len() {
            assert!(decode(&bytes[..length]).is_err());
        }

        for at in [
            0,
            4,
            8,
            12,
            16,
            20,
            HEADER,
            HEADER + 2,
            HEADER + 4,
            HEADER + 6,
            HEADER + 8,
            HEADER + 12,
            HEADER + 16,
            HEADER + RECORD + 2,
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

        assert!(decode(&encode(doc, &[], false).unwrap()).is_err());
        assert!(decode(&encode(doc, b"[]", true).unwrap()).is_err());
        assert!(decode(&encode_with_syntax(&parsed, true).unwrap()).is_err());
    }
}
