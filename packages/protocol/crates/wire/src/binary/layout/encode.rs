//! Encode native serde structs in contract order, including internally tagged choices.
use super::{Error, PayloadCodec, Result, Writer, invalid};
use markdown_runtime_frame::Layout;
use serde::{
    Serialize, Serializer,
    ser::{Impossible, SerializeSeq, SerializeStruct},
};
use smallvec::{SmallVec, smallvec};

pub(super) struct Encoder<'a, 'w> {
    pub layout: &'a Layout,
    pub writer: &'w mut Writer,
}

macro_rules! integers {
    ($($method:ident: $ty:ty),*) => {$(
        fn $method(self, value: $ty) -> Result<Self::Ok> {
            self.serialize_u32(u32::try_from(value).map_err(|_| invalid())?)
        }
    )*};
}

macro_rules! unsupported {
    ($($method:ident($($ty:ty),*) -> $out:ident,)*) => {$(
        fn $method(self, $(_: $ty),*) -> Result<Self::$out> {
            Err(invalid())
        }
    )*};
}

// A choice's first field is its serde tag. The selected layout describes the
// remaining fields and the tag itself consumes only the branch index.
impl<'a, 'w> Serializer for Encoder<'a, 'w> {
    type Ok = Option<&'a Layout>;
    type Error = Error;
    type SerializeStruct = Object<'a, 'w>;
    type SerializeSeq = Array<'a, 'w>;
    type SerializeTuple = Impossible<Self::Ok, Error>;
    type SerializeTupleStruct = Impossible<Self::Ok, Error>;
    type SerializeTupleVariant = Impossible<Self::Ok, Error>;
    type SerializeMap = Impossible<Self::Ok, Error>;
    type SerializeStructVariant = Impossible<Self::Ok, Error>;

    fn serialize_str(self, value: &str) -> Result<Self::Ok> {
        match self.layout {
            Layout::String => self.writer.string(value)?,
            Layout::Literal(expected) if expected == value => {}
            Layout::Variants(items) => {
                let index = items.iter().position(|v| v == value).ok_or_else(invalid)?;
                self.writer.count(index)?;
            }
            Layout::Choice(items) => {
                let index = items
                    .iter()
                    .position(|item| item.choice_tag().is_some_and(|(_, tag)| tag == value))
                    .ok_or_else(invalid)?;
                self.writer.count(index)?;
                return Ok(Some(&items[index]));
            }
            _ => return Err(invalid()),
        }

        Ok(None)
    }

    fn serialize_bool(self, value: bool) -> Result<Self::Ok> {
        if !matches!(self.layout, Layout::Boolean) {
            return Err(invalid());
        }

        self.writer.byte(u8::from(value))?;
        Ok(None)
    }

    fn serialize_u32(self, value: u32) -> Result<Self::Ok> {
        if !matches!(self.layout, Layout::Uint) {
            return Err(invalid());
        }

        self.writer.var(value)?;
        Ok(None)
    }

    fn serialize_f64(self, value: f64) -> Result<Self::Ok> {
        if !matches!(self.layout, Layout::Float) || !value.is_finite() {
            return Err(invalid());
        }

        self.writer.bytes(&value.to_le_bytes())?;
        Ok(None)
    }

    fn serialize_f32(self, value: f32) -> Result<Self::Ok> {
        self.serialize_f64(value.into())
    }

    fn serialize_unit_variant(
        self,
        _: &'static str,
        _: u32,
        name: &'static str,
    ) -> Result<Self::Ok> {
        self.serialize_str(name)
    }

    fn serialize_none(self) -> Result<Self::Ok> {
        if !matches!(self.layout, Layout::Nullable(_)) {
            return Err(invalid());
        }

        self.writer.byte(0)?;
        Ok(None)
    }

    fn serialize_some<T: Serialize + ?Sized>(self, value: &T) -> Result<Self::Ok> {
        let Layout::Nullable(inner) = self.layout else {
            return Err(invalid());
        };

        self.writer.byte(1)?;
        inner.write(self.writer, value)?;
        Ok(None)
    }

    fn serialize_seq(self, len: Option<usize>) -> Result<Self::SerializeSeq> {
        let Layout::Array(item) = self.layout else {
            return Err(invalid());
        };

        let remaining = len.ok_or_else(invalid)?;
        self.writer.count(remaining)?;

        Ok(Array {
            encoder: self,
            item,
            remaining,
        })
    }

    fn serialize_struct(self, _: &'static str, len: usize) -> Result<Self::SerializeStruct> {
        Ok(Object {
            encoder: self,
            widths: smallvec![None; len],
        })
    }

    fn serialize_newtype_struct<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        value: &T,
    ) -> Result<Self::Ok> {
        value.serialize(self)
    }

    fn serialize_newtype_variant<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        _: u32,
        _: &'static str,
        _: &T,
    ) -> Result<Self::Ok> {
        Err(invalid())
    }

    fn serialize_char(self, value: char) -> Result<Self::Ok> {
        self.serialize_str(value.encode_utf8(&mut [0; 4]))
    }

    integers!(serialize_i8: i8, serialize_i16: i16, serialize_i32: i32, serialize_i64: i64, serialize_u64: u64);

    fn serialize_u8(self, value: u8) -> Result<Self::Ok> {
        self.serialize_u32(value.into())
    }

    fn serialize_u16(self, value: u16) -> Result<Self::Ok> {
        self.serialize_u32(value.into())
    }

    unsupported! {
        serialize_bytes(&[u8]) -> Ok,
        serialize_unit() -> Ok,
        serialize_unit_struct(&'static str) -> Ok,
        serialize_tuple(usize) -> SerializeTuple,
        serialize_tuple_struct(&'static str, usize) -> SerializeTupleStruct,
        serialize_tuple_variant(&'static str, u32, &'static str, usize) -> SerializeTupleVariant,
        serialize_map(Option<usize>) -> SerializeMap,
        serialize_struct_variant(&'static str, u32, &'static str, usize) -> SerializeStructVariant,
    }
}

pub(super) struct Array<'a, 'w> {
    encoder: Encoder<'a, 'w>,
    item: &'a Layout,
    remaining: usize,
}

impl<'a> SerializeSeq for Array<'a, '_> {
    type Ok = Option<&'a Layout>;
    type Error = Error;

    fn serialize_element<T: Serialize + ?Sized>(&mut self, value: &T) -> Result<()> {
        self.remaining = self.remaining.checked_sub(1).ok_or_else(invalid)?;
        self.item.write(self.encoder.writer, value)
    }

    fn end(self) -> Result<Self::Ok> {
        if self.remaining != 0 {
            return Err(invalid());
        }

        Ok(None)
    }
}

pub(super) struct Object<'a, 'w> {
    encoder: Encoder<'a, 'w>,
    // Most payloads have at most four fields, including the choice tag.
    widths: SmallVec<[Option<usize>; 4]>,
}

impl<'a> SerializeStruct for Object<'a, '_> {
    type Ok = Option<&'a Layout>;
    type Error = Error;

    fn serialize_field<T: Serialize + ?Sized>(
        &mut self,
        key: &'static str,
        value: &T,
    ) -> Result<()> {
        let writer = &mut *self.encoder.writer;
        let layout = self.encoder.layout;
        let tag = matches!(layout, Layout::Choice(_));

        if tag {
            self.encoder.layout = value
                .serialize(Encoder { layout, writer })?
                .ok_or_else(invalid)?;
        }

        let Layout::Object(fields) = self.encoder.layout else {
            return Err(invalid());
        };

        let index = fields
            .iter()
            .position(|(name, _)| name == key)
            .ok_or_else(invalid)?;
        let field = &fields[index].1;

        if self.widths.len() != fields.len() || self.widths[index].is_some() {
            return Err(invalid());
        }

        let start = writer.as_slice().len();

        if tag {
            if !matches!(field, Layout::Literal(_)) {
                return Err(invalid());
            }
        } else {
            field.write(writer, value)?;
        }

        // Serde emits declaration order. Insert the new field in wire order
        // without retaining its contents in a second buffer.
        let len = writer.as_slice().len() - start;
        let later: usize = self.widths[index + 1..].iter().flatten().sum();

        if later != 0 && len != 0 {
            writer.as_mut_slice()[start - later..].rotate_right(len);
        }

        self.widths[index] = Some(len);
        Ok(())
    }

    fn end(self) -> Result<Self::Ok> {
        let Layout::Object(fields) = self.encoder.layout else {
            return Err(invalid());
        };

        if self.widths.len() != fields.len() || self.widths.iter().any(Option::is_none) {
            return Err(invalid());
        }

        Ok(None)
    }
}
