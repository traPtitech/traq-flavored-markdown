//! Deserialize fields directly from a checked binary record.
use super::{ElementBudget, Error, PayloadCodec, Reader, Result, invalid};
use markdown_runtime_frame::Layout;
use serde::{
    Deserializer,
    de::{DeserializeSeed, IntoDeserializer, MapAccess, SeqAccess, Visitor},
};

pub(super) struct Decoder<'a, 'de> {
    pub layout: &'a Layout,
    pub reader: &'a mut Reader<'de>,
    pub elements: &'a mut ElementBudget,
}

impl<'a, 'de> Decoder<'a, 'de> {
    fn nested<'b>(&'b mut self, layout: &'b Layout) -> Decoder<'b, 'de> {
        Decoder {
            layout,
            reader: self.reader,
            elements: self.elements,
        }
    }

    fn variant(&mut self) -> Result<&'a str> {
        let Layout::Variants(items) = self.layout else {
            return Err(invalid());
        };

        items
            .as_slice()
            .get(self.reader.var()? as usize)
            .map(String::as_str)
            .ok_or_else(invalid)
    }
}

impl<'de> Deserializer<'de> for Decoder<'_, 'de> {
    type Error = Error;

    fn deserialize_any<V: Visitor<'de>>(mut self, visitor: V) -> Result<V::Value> {
        match self.layout {
            Layout::String => visitor.visit_borrowed_str(self.reader.string()?),
            Layout::Boolean => visitor.visit_bool(self.reader.boolean()?),
            Layout::Uint => visitor.visit_u32(self.reader.var()?),
            Layout::Float => {
                let value = f64::from_le_bytes(self.reader.take(8)?.try_into().unwrap());

                if !value.is_finite() {
                    return Err(invalid());
                }

                visitor.visit_f64(value)
            }
            Layout::Variants(_) => visitor.visit_str(self.variant()?),
            Layout::Literal(text) => visitor.visit_str(text),
            Layout::Nullable(inner) => {
                if self.reader.boolean()? {
                    visitor.visit_some(self.nested(inner))
                } else {
                    visitor.visit_none()
                }
            }
            Layout::Choice(items) => {
                let item = items
                    .as_slice()
                    .get(self.reader.var()? as usize)
                    .ok_or_else(invalid)?;
                self.nested(item).deserialize_any(visitor)
            }
            Layout::Object(fields) => {
                let mut object = Object {
                    decoder: self,
                    fields: fields.as_slice(),
                };
                let value = visitor.visit_map(&mut object)?;

                if !object.fields.is_empty() {
                    return Err(invalid());
                }

                Ok(value)
            }
            Layout::Array(item) => {
                let remaining = self.reader.var()? as usize;
                self.elements.charge(remaining)?;

                if remaining.saturating_mul(item.minimum_bytes()) > self.reader.remaining().len() {
                    return Err(invalid());
                }

                let mut array = Array {
                    decoder: self.nested(item),
                    remaining,
                };
                let value = visitor.visit_seq(&mut array)?;

                if array.remaining != 0 {
                    return Err(invalid());
                }

                Ok(value)
            }
        }
    }

    fn deserialize_enum<V: Visitor<'de>>(
        mut self,
        _: &'static str,
        _: &'static [&'static str],
        visitor: V,
    ) -> Result<V::Value> {
        visitor.visit_enum(self.variant()?.into_deserializer())
    }

    fn deserialize_newtype_struct<V: Visitor<'de>>(
        self,
        _: &'static str,
        visitor: V,
    ) -> Result<V::Value> {
        visitor.visit_newtype_struct(self)
    }

    serde::forward_to_deserialize_any! {
        bool i8 i16 i32 i64 u8 u16 u32 u64 f32 f64 char str string bytes byte_buf option
        unit unit_struct seq tuple tuple_struct map struct identifier ignored_any
    }
}

struct Object<'a, 'de> {
    decoder: Decoder<'a, 'de>,
    fields: &'a [(String, Layout)],
}

impl<'de> MapAccess<'de> for Object<'_, 'de> {
    type Error = Error;

    fn next_key_seed<K: DeserializeSeed<'de>>(&mut self, seed: K) -> Result<Option<K::Value>> {
        let Some((name, _)) = self.fields.first() else {
            return Ok(None);
        };

        seed.deserialize(name.as_str().into_deserializer())
            .map(Some)
    }

    fn next_value_seed<V: DeserializeSeed<'de>>(&mut self, seed: V) -> Result<V::Value> {
        let ((_, field), rest) = self.fields.split_first().ok_or_else(invalid)?;
        self.fields = rest;
        seed.deserialize(self.decoder.nested(field))
    }
}

struct Array<'a, 'de> {
    decoder: Decoder<'a, 'de>,
    remaining: usize,
}

impl<'de> SeqAccess<'de> for Array<'_, 'de> {
    type Error = Error;

    fn next_element_seed<T: DeserializeSeed<'de>>(&mut self, seed: T) -> Result<Option<T::Value>> {
        if self.remaining == 0 {
            return Ok(None);
        }

        self.remaining -= 1;
        seed.deserialize(self.decoder.nested(self.decoder.layout))
            .map(Some)
    }
}
