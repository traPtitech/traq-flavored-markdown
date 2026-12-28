//! TFMB record layout, tree reconstruction and document limits.
use crate::{Error, ErrorCode};
use markdown_ast::{AnyPayload, Document, DocumentBuilder, NodeInput, Span, ValidationLimits};
use markdown_runtime_frame::{
    EXTERNAL_SOURCE, MAGIC, ROOT, SOURCE_TEXT, header, header::SIZE as HEADER, record,
    record::SIZE as RECORD,
};

type Result<T> = std::result::Result<T, Error>;

pub enum Encoding {
    Inline(u16),
    SourceText(u16),
}

pub enum Payload<'a> {
    Inline(&'a [u8]),
    SourceText(&'a str),
}

fn take<'a>(input: &mut &'a [u8], len: usize) -> Result<&'a [u8]> {
    let (head, tail) = input.split_at_checked(len).ok_or_else(invalid)?;
    *input = tail;
    Ok(head)
}

fn invalid() -> Error {
    Error::new(ErrorCode::InvalidDocument, "invalid binary document")
}

pub struct Writer {
    bytes: Vec<u8>,
    limit: usize,
}

impl Writer {
    pub fn new(limit: usize) -> Self {
        Self {
            bytes: Vec::new(),
            limit,
        }
    }

    pub fn as_slice(&self) -> &[u8] {
        &self.bytes
    }

    pub fn as_mut_slice(&mut self) -> &mut [u8] {
        &mut self.bytes
    }

    pub fn into_bytes(self) -> Vec<u8> {
        self.bytes
    }

    pub fn json(&mut self, value: &impl serde::Serialize) -> Result<()> {
        let remaining = self.limit - self.bytes.len();
        markdown_codec::write_json(&mut self.bytes, value, remaining)
            .map_err(|error| Error::encoding(error, self.limit))
    }

    fn check_capacity(&self, length: usize) -> Result<()> {
        if length > self.limit - self.bytes.len() {
            return Err(Error::limit(
                "output_bytes",
                self.limit,
                self.bytes.len().checked_add(length),
            ));
        }

        Ok(())
    }

    pub fn repeat(&mut self, range: std::ops::Range<usize>) -> Result<()> {
        if self.bytes.get(range.clone()).is_none() {
            return Err(Error::new(
                ErrorCode::InternalError,
                "invalid reply byte range",
            ));
        }

        self.check_capacity(range.len())?;
        self.bytes.extend_from_within(range);
        Ok(())
    }

    pub fn bytes(&mut self, bytes: &[u8]) -> Result<()> {
        self.check_capacity(bytes.len())?;
        self.bytes.extend_from_slice(bytes);
        Ok(())
    }

    pub fn byte(&mut self, byte: u8) -> Result<()> {
        self.bytes(&[byte])
    }

    pub fn count(&mut self, n: usize) -> Result<()> {
        self.var(u32::try_from(n).map_err(|_| invalid())?)
    }

    pub fn var(&mut self, mut n: u32) -> Result<()> {
        while n >= 128 {
            self.byte(n as u8 | 128)?;
            n >>= 7;
        }

        self.byte(n as u8)
    }

    pub fn string(&mut self, value: &str) -> Result<()> {
        self.count(value.len())?;
        self.bytes(value.as_bytes())
    }
}

pub fn write(
    out: &mut Writer,
    document: &Document,
    include_source: bool,
    mut encode: impl FnMut(&mut Writer, &AnyPayload, &str) -> Result<Encoding>,
) -> Result<()> {
    document
        .check_limits(ValidationLimits::default())
        .map_err(|e| Error::validation(&e))?;

    let count = document.node_count();
    if count > usize::from(ROOT) {
        return Err(invalid());
    }

    let start = out.bytes.len();
    let records = start + HEADER;
    let base = records + count * RECORD;
    if base > out.limit {
        return Err(Error::limit("output_bytes", out.limit, Some(base)));
    }

    out.bytes.resize(base, 0);
    header::MAGIC.put_bytes(&mut out.bytes[start..], *MAGIC);
    header::COUNT.put(&mut out.bytes[start..], count);

    for node in document.nodes() {
        let span = node.span();
        let parent = node.parent().map_or(ROOT, |n| n.id().index() as u16);
        let offset = out.bytes.len() - base;
        let text = &document.source()[span.start..span.end];
        let (kind, flags) = match encode(out, node.data(), text)? {
            Encoding::Inline(kind) => (kind, 0),
            Encoding::SourceText(kind) if out.bytes.len() == base + offset => (kind, SOURCE_TEXT),
            Encoding::SourceText(_) => return Err(invalid()),
        };

        let record = &mut out.bytes[records + RECORD * node.id().index()..];
        record::KIND.put(record, kind);
        record::PARENT.put(record, parent);
        record::END.put(record, node.subtree_end() as u16);
        record::FLAGS.put(record, flags);
        record::START_BYTE.put(record, span.start);
        record::END_BYTE.put(record, span.end);
        record::OFFSET.put(record, offset);
    }

    let payload_len = out.bytes.len() - base;
    header::PAYLOAD.put(&mut out.bytes[start..], payload_len);
    let source = document.source().as_bytes();
    header::SOURCE.put(
        &mut out.bytes[start..],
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

/// Consumer inputs are standalone documents with an embedded source.
pub fn decode(
    bytes: &[u8],
    max_input: usize,
    mut decode_payload: impl FnMut(u16, Payload<'_>) -> Result<AnyPayload>,
) -> Result<Document> {
    if bytes.len() > max_input {
        return Err(Error::limit("input_bytes", max_input, Some(bytes.len())));
    }

    let mut input = bytes;
    let header = take(&mut input, HEADER)?;

    if header::MAGIC.get_bytes(header) != *MAGIC || header::SOURCE.get(header) == EXTERNAL_SOURCE {
        return Err(invalid());
    }

    let limits = ValidationLimits::default();
    let count = header::COUNT.get(header);

    if count > limits.nodes {
        return Err(Error::limit("nodes", limits.nodes, Some(count)));
    }

    if count > usize::from(ROOT) {
        return Err(invalid());
    }

    let records = take(&mut input, count * RECORD)?;
    let payloads = take(&mut input, header::PAYLOAD.get(header))?;
    let source = std::str::from_utf8(take(&mut input, header::SOURCE.get(header))?)
        .map_err(|_| invalid())?;

    if source.len() > limits.source_bytes {
        return Err(Error::limit(
            "source_bytes",
            limits.source_bytes,
            Some(source.len()),
        ));
    }

    if !input.is_empty() || (count == 0 && !payloads.is_empty()) {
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
            error.span = crate::wire_span(span);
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

        let bytes = payloads
            .get(offset..next)
            .ok_or_else(|| at_node(invalid()))?;
        let payload = match record::FLAGS.get(record) {
            0 => Payload::Inline(bytes),
            SOURCE_TEXT if bytes.is_empty() => Payload::SourceText(
                source
                    .get(span.start..span.end)
                    .ok_or_else(|| at_node(invalid()))?,
            ),
            _ => return Err(at_node(invalid())),
        };

        let data = decode_payload(record::KIND.get(record), payload).map_err(at_node)?;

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
    use markdown_ast::{NodeData, NodeStructure};

    #[derive(Debug, Clone, PartialEq)]
    struct Token(String);

    impl NodeData for Token {
        fn structure() -> &'static NodeStructure {
            const { &NodeStructure::opaque() }
        }

        fn payload_bytes(&self) -> usize {
            self.0.len()
        }
    }

    fn encode_token(out: &mut Writer, data: &AnyPayload, source: &str) -> Result<Encoding> {
        let token = data.downcast_ref::<Token>().unwrap();
        if token.0 == source {
            return Ok(Encoding::SourceText(7));
        }

        out.bytes(token.0.as_bytes())?;
        Ok(Encoding::Inline(7))
    }

    fn decode_token(kind: u16, payload: Payload<'_>) -> Result<AnyPayload> {
        if kind != 7 {
            return Err(invalid());
        }

        let value = match payload {
            Payload::Inline(bytes) => std::str::from_utf8(bytes).map_err(|_| invalid())?,
            Payload::SourceText(value) => value,
        };

        Ok(AnyPayload::new(Token(value.to_owned())))
    }

    fn fixture() -> Document {
        DocumentBuilder::from_nodes(
            "日x".to_owned(),
            vec![
                NodeInput::leaf(Span { start: 0, end: 3 }, Token("日".into())),
                NodeInput::leaf(Span { start: 3, end: 4 }, Token("normalized".into())),
            ],
        )
        .finish()
        .unwrap()
    }

    #[test]
    fn custom_tokens_round_trip_with_inline_and_borrowed_text() {
        let document = fixture();
        let mut out = Writer::new(128);
        write(&mut out, &document, true, encode_token).unwrap();
        let bytes = out.into_bytes();

        assert_eq!(header::PAYLOAD.get(&bytes), "normalized".len());
        assert_eq!(record::FLAGS.get(&bytes[HEADER..]), SOURCE_TEXT);
        assert_eq!(record::FLAGS.get(&bytes[HEADER + RECORD..]), 0);
        assert_eq!(decode(&bytes, bytes.len(), decode_token).unwrap(), document);

        let err = decode(&bytes, bytes.len() - 1, decode_token).unwrap_err();
        assert_eq!(err.resource.as_deref(), Some("input_bytes"));

        let mut small = Writer::new(bytes.len() - 1);
        let err = write(&mut small, &document, true, encode_token).unwrap_err();
        assert_eq!(err.resource.as_deref(), Some("output_bytes"));
    }

    #[test]
    fn flags_and_source_references_are_checked_before_decoding_payloads() {
        let mut out = Writer::new(128);
        write(&mut out, &fixture(), true, encode_token).unwrap();

        for flags in [SOURCE_TEXT, 2, SOURCE_TEXT | 2] {
            let mut bytes = out.as_slice().to_vec();
            record::FLAGS.put(&mut bytes[HEADER + RECORD..], flags);
            let err = decode(&bytes, 128, decode_token).unwrap_err();
            assert_eq!(err.node_path.as_deref(), Some([1].as_slice()));
        }

        let mut bytes = out.into_bytes();
        record::END_BYTE.put(&mut bytes[HEADER..], 1);
        assert!(decode(&bytes, 128, |_, _| panic!("split UTF-8")).is_err());

        let mut out = Writer::new(128);
        let result = write(&mut out, &fixture(), true, |out, _, _| {
            out.byte(1)?;
            Ok(Encoding::SourceText(7))
        });
        assert!(result.is_err());
    }
}
