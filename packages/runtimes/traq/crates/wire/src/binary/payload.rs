//! Concrete node types and the traQ payload table.
use super::layout::{ElementBudget, KINDS, PayloadCodec};
use super::{Reader, Result, Writer, invalid};
use crate::{SOURCE_TEXT_LAYOUT, nodes::codec};
use markdown_ast::AnyPayload;
use markdown_commonmark_contracts::Text;
use markdown_runtime_frame::compare_utf16;
use markdown_runtime_wire::{
    Error,
    document::{Encoding, Payload},
};

pub(super) fn encode(out: &mut Writer, data: &AnyPayload, source_text: &str) -> Result<Encoding> {
    let (name, value) = codec().payload_for_encoding(data).ok_or_else(invalid)?;
    let index = KINDS
        .binary_search_by(|(key, _)| compare_utf16(key, name))
        .map_err(|_| invalid())?;
    let kind = u16::try_from(index).map_err(|_| invalid())?;
    let layout = &KINDS[index].1;

    if let Some(text) = data.downcast_ref::<Text>() {
        if source_text == text.value {
            return Ok(Encoding::SourceText(kind));
        }

        out.string(&text.value)?;
    } else if !layout.is_empty_object() {
        layout.write(out, &serde_json::to_value(value).map_err(|_| invalid())?)?;
    }

    Ok(Encoding::Inline(kind))
}

pub(super) fn decode(
    kind: u16,
    payload: Payload<'_>,
    elements: &mut ElementBudget,
) -> Result<AnyPayload> {
    let (name, layout) = KINDS.get(usize::from(kind)).ok_or_else(invalid)?;

    let mut input = match payload {
        Payload::Inline(bytes) => Reader(bytes),
        Payload::SourceText(value) if name == SOURCE_TEXT_LAYOUT.kind => {
            return Ok(AnyPayload::new(Text {
                value: value.to_owned(),
            }));
        }
        Payload::SourceText(_) => return Err(invalid()),
    };

    let data = if name == SOURCE_TEXT_LAYOUT.kind {
        AnyPayload::new(Text {
            value: input.string()?.to_owned(),
        })
    } else {
        codec()
            .decode_payload(name, layout.read(&mut input, elements)?)
            .map_err(Error::document)?
    };

    if !input.0.is_empty() {
        return Err(invalid());
    }

    Ok(data)
}
