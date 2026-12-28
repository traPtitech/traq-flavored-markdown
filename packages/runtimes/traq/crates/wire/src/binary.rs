//! TFMB documents and TFMR replies share one preorder index for nodes and source facts.
mod layout;
pub use markdown_runtime_frame::Layout;
mod syntax;

use crate::{
    SOURCE_TEXT_LAYOUT,
    limits::{MAX_INPUT, MAX_OUTPUT},
    nodes::codec,
};
use layout::{ElementBudget, KINDS, PayloadCodec};
use markdown_ast::{AnyPayload, Document, DocumentBuilder, NodeInput, Span, ValidationLimits};
use markdown_commonmark_contracts::Text;
use markdown_runtime_wire::{Error, ErrorCode};
use std::sync::LazyLock;
use traq_markdown_grammar::ParsedSyntax;

use markdown_runtime_frame::{
    EXTERNAL_SOURCE, ROOT, SOURCE_TEXT, compare_utf16, header, header::SIZE as HEADER, record,
    record::SIZE as RECORD, reply,
};
pub use markdown_runtime_frame::{MAGIC, REPLY_MAGIC};

type Result<T> = std::result::Result<T, Error>;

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
            return Err(Error::limit(
                "output_bytes",
                MAX_OUTPUT,
                self.0.len().checked_add(bytes.len()),
            ));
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

/// The caller may supply the original source separately for a parse response.
pub fn encode(document: &Document, include_source: bool) -> Result<Vec<u8>> {
    let mut out = Writer(Vec::new());
    write_document(&mut out, document, include_source)?;

    Ok(out.0)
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
    encode_reply(document, true, |out| {
        out.byte(b'[')?;

        for (index, result) in results.into_iter().enumerate() {
            let value = result?;

            if index > 0 {
                out.byte(b',')?;
            }

            let remaining = MAX_OUTPUT - out.0.len();
            markdown_codec::write_json(&mut out.0, &value, remaining)
                .map_err(|error| Error::encoding(error, MAX_OUTPUT))?;
        }

        out.byte(b']')
    })
}

fn encode_reply(
    document: Option<ReplyDocument<'_>>,
    include_source: bool,
    write_results: impl FnOnce(&mut Writer) -> Result<()>,
) -> Result<Vec<u8>> {
    let mut out = Writer(vec![0; reply::SIZE]);
    reply::MAGIC.put_bytes(&mut out.0, *REPLY_MAGIC);

    let syntax = match document {
        None => None,
        Some(ReplyDocument::Plain(document)) => {
            write_document(&mut out, document, include_source)?;
            None
        }
        Some(ReplyDocument::WithSyntax(parsed)) => {
            write_document(&mut out, parsed.document(), include_source)?;
            Some(parsed)
        }
    };
    let document_end = out.0.len();

    if let Some(parsed) = syntax {
        syntax::write(&mut out, parsed)?;
    }

    let syntax_end = out.0.len();
    write_results(&mut out)?;
    let results_end = out.0.len();

    reply::DOCUMENT.put(&mut out.0, document_end - reply::SIZE);
    reply::SYNTAX.put(&mut out.0, syntax_end - document_end);
    reply::RESULTS.put(&mut out.0, results_end - syntax_end);

    Ok(out.0)
}

fn write_document(out: &mut Writer, document: &Document, include_source: bool) -> Result<()> {
    document
        .check_limits(ValidationLimits::default())
        .map_err(|e| Error::validation(&e))?;

    let count = document.node_count();
    let start = out.0.len();
    let records = start + HEADER;
    let base = records + count * RECORD;
    if base > MAX_OUTPUT {
        return Err(Error::limit("output_bytes", MAX_OUTPUT, Some(base)));
    }

    out.0.resize(base, 0);
    header::MAGIC.put_bytes(&mut out.0[start..], *MAGIC);
    header::COUNT.put(&mut out.0[start..], count);

    for node in document.nodes() {
        let (name, data) = codec()
            .payload_for_encoding(node.data())
            .ok_or_else(invalid)?;
        let kind = KINDS
            .binary_search_by(|(key, _)| compare_utf16(key, name))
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
        } else if !layout.is_empty_object() {
            layout.write(out, &serde_json::to_value(data).map_err(|_| invalid())?)?;
        }

        let record = &mut out.0[records + RECORD * node.id().index()..];
        record::KIND.put(record, kind as u16);
        record::PARENT.put(record, parent);
        record::END.put(record, node.subtree_end() as u16);
        record::FLAGS.put(record, flags);
        record::START_BYTE.put(record, span.start);
        record::END_BYTE.put(record, span.end);
        record::OFFSET.put(record, offset);
    }

    let payload_len = out.0.len() - base;
    header::PAYLOAD.put(&mut out.0[start..], payload_len);
    let source = document.source().as_bytes();
    header::SOURCE.put(
        &mut out.0[start..],
        if include_source {
            source.len()
        } else {
            EXTERNAL_SOURCE
        },
    );

    if include_source {
        out.bytes(source)?;
    }

    Ok(())
}

fn payload(
    record: &[u8],
    source: &str,
    span: Span,
    bytes: &[u8],
    elements: &mut ElementBudget,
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
            .decode_payload(name, layout.read(&mut input, elements)?)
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

/// Consumer inputs are standalone documents with an embedded source.
pub fn decode(bytes: &[u8]) -> Result<Document> {
    if bytes.len() > MAX_INPUT {
        return Err(Error::limit("input_bytes", MAX_INPUT, Some(bytes.len())));
    }

    let mut input = Reader(bytes);
    let header = input.take(HEADER)?;

    if header::MAGIC.get_bytes(header) != *MAGIC || header::SOURCE.get(header) == EXTERNAL_SOURCE {
        return Err(invalid());
    }

    let limits = ValidationLimits::default();
    let count = header::COUNT.get(header);

    if count > limits.nodes {
        return Err(Error::limit("nodes", limits.nodes, Some(count)));
    }

    let records = input.take(count * RECORD)?;
    let payloads = input.take(header::PAYLOAD.get(header))?;
    let source =
        std::str::from_utf8(input.take(header::SOURCE.get(header))?).map_err(|_| invalid())?;

    if source.len() > limits.source_bytes {
        return Err(Error::limit(
            "source_bytes",
            limits.source_bytes,
            Some(source.len()),
        ));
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
    let mut elements = ElementBudget::new(limits.payload_bytes);
    let mut roots = 0;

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

        let span = Span {
            start: record::START_BYTE.get(record),
            end: record::END_BYTE.get(record),
        };

        let at_node = |mut error: Error| {
            let path: Vec<_> = std::iter::once(roots)
                .chain(stack.iter().map(|frame| frame.children.len()))
                .collect();
            error.span = markdown_runtime_wire::wire_span(span);
            error.at_node(&path)
        };

        if stack.len() >= limits.depth {
            return Err(at_node(Error::limit(
                "depth",
                limits.depth,
                Some(stack.len() + 1),
            )));
        }

        let next = if i + 1 == count {
            payloads.len()
        } else {
            record::OFFSET.get(&records[(i + 1) * RECORD..])
        };

        let data = payload(
            record,
            source,
            span,
            payloads
                .get(offset..next)
                .ok_or_else(|| at_node(invalid()))?,
            &mut elements,
        )
        .map_err(at_node)?;

        offset = next;
        let actual = total.checked_add(data.payload_bytes());
        total = actual
            .filter(|n| *n <= limits.payload_bytes)
            .ok_or_else(|| at_node(Error::limit("payload_bytes", limits.payload_bytes, actual)))?;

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
                roots += 1;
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
