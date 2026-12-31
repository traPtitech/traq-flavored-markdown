//! Fixed TFMB and TFMR layouts shared by Rust codecs and contract exporters.
#![forbid(unsafe_code)]

mod layout;
pub use layout::{Layout, LayoutEntries, compare_utf16};

use serde::Serialize;

pub const MAGIC: &[u8; 4] = b"TFMB";
pub const REPLY_MAGIC: &[u8; 4] = b"TFMR";
pub const ROOT: u16 = u16::MAX;
pub const EXTERNAL_SOURCE: usize = u32::MAX as usize;
pub const SOURCE_TEXT: u16 = 1;
pub const MAX_LAYOUT_DEPTH: usize = 32;
pub const MAX_LAYOUT_KINDS: usize = u16::MAX as usize + 1;

/// Callers bound the entire header or record before accessing individual fields.
#[derive(Clone, Copy)]
pub struct Field<const WIDTH: usize>(usize);

impl<const WIDTH: usize> Field<WIDTH> {
    pub const fn offset(self) -> usize {
        self.0
    }

    pub fn get_bytes(self, bytes: &[u8]) -> [u8; WIDTH] {
        bytes[self.0..self.0 + WIDTH].try_into().unwrap()
    }

    pub fn put_bytes(self, bytes: &mut [u8], value: [u8; WIDTH]) {
        bytes[self.0..self.0 + WIDTH].copy_from_slice(&value);
    }
}

impl Field<2> {
    pub fn get(self, bytes: &[u8]) -> u16 {
        u16::from_le_bytes(self.get_bytes(bytes))
    }

    pub fn put(self, bytes: &mut [u8], value: u16) {
        self.put_bytes(bytes, value.to_le_bytes());
    }
}

impl Field<4> {
    pub fn get(self, bytes: &[u8]) -> usize {
        u32::from_le_bytes(self.get_bytes(bytes)) as usize
    }

    pub fn put(self, bytes: &mut [u8], value: usize) {
        self.put_bytes(
            bytes,
            u32::try_from(value)
                .expect("frame field exceeds u32")
                .to_le_bytes(),
        );
    }
}

type Fields = &'static [(&'static str, u32)];

macro_rules! frame {
    ($module:ident { $($field:ident: $ty:ident => $key:literal),+ $(,)? }) => {
        pub mod $module {
            use super::{Field, Fields};

            pub(super) const FIELDS: Fields = &[$(($key, $ty::BITS)),+];
            frame!(@offset 0; $($field: $ty,)+);
        }
    };
    (@offset $offset:expr; $field:ident: $ty:ident, $($rest:tt)*) => {
        pub const $field: Field<{size_of::<$ty>()}> = Field($offset);
        frame!(@offset $offset + size_of::<$ty>(); $($rest)*);
    };
    (@offset $offset:expr;) => {
        pub const SIZE: usize = $offset;
    };
}

frame!(header {
    MAGIC: u32 => "magic",
    COUNT: u32 => "count",
    PAYLOAD: u32 => "payload",
    SOURCE: u32 => "source",
});

frame!(reply {
    MAGIC: u32 => "magic",
    DOCUMENT: u32 => "document",
    SYNTAX: u32 => "syntax",
    RESULTS: u32 => "results",
});

frame!(record {
    KIND: u16 => "kind",
    PARENT: u16 => "parent",
    END: u16 => "end",
    FLAGS: u16 => "flags",
    START_BYTE: u32 => "startByte",
    END_BYTE: u32 => "endByte",
    OFFSET: u32 => "offset",
});

macro_rules! markers {
    ($($name:ident),+ $(,)?) => {
        #[derive(Debug, Clone, Copy, Serialize)]
        #[serde(rename_all = "camelCase")]
        #[repr(u8)]
        pub enum Marker {
            $($name),+
        }

        const MARKERS: &[Marker] = &[$(Marker::$name),+];
    };
}

markers!(Open, Close, Prefix, Info, Separator, Definition);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentFormat {
    magic: &'static str,
    reply_magic: &'static str,
    byte_order: &'static str,
    integer: &'static str,
    float: &'static str,
    root: u16,
    external_source: usize,
    source_text: u16,
    max_layout_depth: usize,
    max_layout_kinds: usize,
    header: Fields,
    reply: Fields,
    record: Fields,
    markers: &'static [Marker],
    sections: &'static [&'static str],
    reply_sections: &'static [&'static str],
}

const fn magic(bytes: &'static [u8; 4]) -> &'static str {
    match str::from_utf8(bytes) {
        Ok(value) => value,
        Err(_) => panic!("frame magic must be UTF-8"),
    }
}

pub static DOCUMENT_FORMAT: DocumentFormat = DocumentFormat {
    magic: magic(MAGIC),
    reply_magic: magic(REPLY_MAGIC),
    byte_order: "little",
    integer: "uleb128-u32",
    float: "ieee754-f64",
    root: ROOT,
    external_source: EXTERNAL_SOURCE,
    source_text: SOURCE_TEXT,
    max_layout_depth: MAX_LAYOUT_DEPTH,
    max_layout_kinds: MAX_LAYOUT_KINDS,
    header: header::FIELDS,
    reply: reply::FIELDS,
    record: record::FIELDS,
    markers: MARKERS,
    sections: &["records", "payload", "source"],
    reply_sections: &["document", "syntax", "results"],
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixed_fields_pack_little_endian_words_without_padding() {
        let mut bytes = [0; record::SIZE];
        record::KIND.put(&mut bytes, 0x0201);
        record::PARENT.put(&mut bytes, 0x0403);
        record::END.put(&mut bytes, 0x0605);
        record::FLAGS.put(&mut bytes, 0x0807);
        record::START_BYTE.put(&mut bytes, 0x0c0b0a09);
        record::END_BYTE.put(&mut bytes, 0x100f0e0d);
        record::OFFSET.put(&mut bytes, 0x14131211);

        assert_eq!(bytes, std::array::from_fn(|index| (index + 1) as u8));
        assert_eq!(record::PARENT.get(&bytes), 0x0403);
        assert_eq!(record::END_BYTE.get(&bytes), 0x100f0e0d);
    }

    #[test]
    fn exported_layout_matches_the_runtime_sizes_and_discriminants() {
        let format = &DOCUMENT_FORMAT;

        for (fields, size) in [
            (format.header, header::SIZE),
            (format.reply, reply::SIZE),
            (format.record, record::SIZE),
        ] {
            let bits: u32 = fields.iter().map(|(_, width)| width).sum();
            assert_eq!(bits as usize, size * 8);
        }

        for (index, &marker) in format.markers.iter().enumerate() {
            assert_eq!(index, marker as usize);
        }

        assert_eq!(format.magic.as_bytes(), MAGIC);
        assert_eq!(format.reply_magic.as_bytes(), REPLY_MAGIC);
    }
}
