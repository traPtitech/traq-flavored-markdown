//! Bind the distribution's Rust types to the generated TFMB kind order once.
use super::{Layout, Result, layout};
use crate::SOURCE_TEXT_LAYOUT;
use markdown_ast::{AnyPayload, NodeData};
use markdown_commonmark_contracts::Text;
use markdown_runtime_wire::{
    binary::{ElementBudget, PayloadCodec, Reader, Writer, invalid},
    document::{Encoding, Payload},
};
use serde::{Serialize, de::DeserializeOwned};
use std::{any::TypeId, collections::HashMap, sync::LazyLock};

enum Binding {
    Text,
    Empty(AnyPayload),
    Fields {
        layout: &'static Layout,
        write: fn(&Layout, &mut Writer, &AnyPayload) -> Result<()>,
        read: fn(&Layout, &mut Reader<'_>, &mut ElementBudget) -> Result<AnyPayload>,
    },
}

impl Binding {
    fn of<T: NodeData + Serialize + DeserializeOwned>(layout: &'static Layout) -> Self {
        if TypeId::of::<T>() == TypeId::of::<Text>() {
            assert!(matches!(layout, Layout::Object(fields)
                if matches!(fields.as_slice(), [(key, Layout::String)] if key == SOURCE_TEXT_LAYOUT.field)));

            return Self::Text;
        }

        if layout.is_empty_object() {
            // Empty records have exactly one representation for their native type.
            let value = layout
                .read::<T>(&mut Reader::new(&[]), &mut ElementBudget::new(0))
                .expect("empty payload matches its contract");

            return Self::Empty(AnyPayload::new(value));
        }

        Self::Fields {
            layout,
            write: |layout, out, data| {
                layout.write(out, data.downcast_ref::<T>().ok_or_else(invalid)?)
            },
            read: |layout, input, elements| layout.read::<T>(input, elements).map(AnyPayload::new),
        }
    }
}

struct Table {
    kinds: HashMap<TypeId, u16>,
    entries: Vec<Binding>,
}

static TABLE: LazyLock<Table> = LazyLock::new(|| {
    type Bind = fn(&'static Layout) -> Binding;
    let mut bindings: HashMap<&str, (TypeId, Bind)> = HashMap::new();

    macro_rules! register {
        ($group:literal; $($ty:ty => $kind:literal),+ $(,)?) => {
            $(
                let binding = (TypeId::of::<$ty>(), Binding::of::<$ty> as Bind);
                assert!(bindings.insert($kind, binding).is_none());
            )*
        };
    }

    traq_markdown_nodes::selected_node_catalogs!(register);

    let mut kinds = HashMap::with_capacity(bindings.len());
    let mut entries = Vec::with_capacity(bindings.len());

    for (index, (name, layout)) in layout().iter().enumerate() {
        let (native, bind) = bindings
            .remove(name.as_str())
            .expect("registered payload layout");
        let kind = u16::try_from(index).expect("validated TFMB kind count");

        assert_eq!(
            native == TypeId::of::<Text>(),
            name == SOURCE_TEXT_LAYOUT.kind
        );
        assert!(kinds.insert(native, kind).is_none());
        entries.push(bind(layout));
    }

    assert!(bindings.is_empty());
    Table { kinds, entries }
});

pub(super) fn encode(out: &mut Writer, data: &AnyPayload, source_text: &str) -> Result<Encoding> {
    let table = &*TABLE;
    let kind = *table
        .kinds
        .get(&data.payload_type_id())
        .ok_or_else(invalid)?;

    match &table.entries[usize::from(kind)] {
        Binding::Text => {
            let text = data.downcast_ref::<Text>().ok_or_else(invalid)?;

            if source_text == text.value {
                return Ok(Encoding::SourceText(kind));
            }

            out.string(&text.value)?;
        }
        Binding::Empty(_) => {}
        Binding::Fields { layout, write, .. } => write(layout, out, data)?,
    }

    Ok(Encoding::Inline(kind))
}

pub(super) fn decode(
    kind: u16,
    payload: Payload<'_>,
    elements: &mut ElementBudget,
) -> Result<AnyPayload> {
    let binding = TABLE.entries.get(usize::from(kind)).ok_or_else(invalid)?;

    let mut input = match payload {
        Payload::Inline(bytes) => Reader::new(bytes),
        Payload::SourceText(value) if matches!(binding, Binding::Text) => {
            return Ok(AnyPayload::new(Text {
                value: value.to_owned(),
            }));
        }
        Payload::SourceText(_) => return Err(invalid()),
    };

    let data = match binding {
        Binding::Text => AnyPayload::new(Text {
            value: input.string()?.to_owned(),
        }),
        Binding::Empty(value) => value.clone(),
        Binding::Fields { layout, read, .. } => read(layout, &mut input, elements)?,
    };

    input.finish()?;
    Ok(data)
}
