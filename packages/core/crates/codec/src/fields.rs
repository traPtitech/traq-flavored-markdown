//! Borrow raw field values at the input boundary; never construct a JSON tree.
use serde::{
    Deserialize, Deserializer,
    de::{DeserializeOwned, Error, MapAccess, Visitor, value::MapDeserializer},
};

use serde_json::value::RawValue;
use std::{
    borrow::Cow,
    collections::{BTreeMap, btree_map::Entry},
    fmt,
};

#[derive(Deserialize)]
pub(crate) struct Key<'a>(#[serde(borrow)] pub Cow<'a, str>);

pub(crate) struct Fields<'a>(BTreeMap<Cow<'a, str>, &'a RawValue>);

impl<'de> Deserialize<'de> for Fields<'de> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Object;

        impl<'de> Visitor<'de> for Object {
            type Value = Fields<'de>;

            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("an object with distinct field names")
            }

            fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Self::Value, M::Error> {
                let mut fields = BTreeMap::new();

                while let Some((Key(key), value)) = map.next_entry::<Key<'de>, &'de RawValue>()? {
                    match fields.entry(key) {
                        Entry::Vacant(slot) => {
                            slot.insert(value);
                        }
                        Entry::Occupied(slot) => {
                            return Err(M::Error::custom(format!(
                                "duplicate field {:?}",
                                slot.key()
                            )));
                        }
                    }
                }

                Ok(Fields(fields))
            }
        }

        deserializer.deserialize_map(Object)
    }
}

impl<'a> Fields<'a> {
    pub fn take(&mut self, name: &str) -> crate::Result<&'a RawValue> {
        self.remove(name)
            .ok_or_else(|| crate::Error::new(crate::ErrorKind::MissingField { name: name.into() }))
    }

    pub fn take_as<T: Deserialize<'a>>(&mut self, name: &str) -> crate::Result<T> {
        Ok(T::deserialize(self.take(name)?)?)
    }

    pub fn remove(&mut self, name: &str) -> Option<&'a RawValue> {
        self.0.remove(name)
    }

    pub fn deserialize_into<T: DeserializeOwned>(self) -> serde_json::Result<T> {
        T::deserialize(MapDeserializer::new(self.0.into_iter()))
    }

    pub fn end(self) -> crate::Result<()> {
        if self.0.is_empty() {
            Ok(())
        } else {
            Err(crate::Error::new(crate::ErrorKind::UnknownFields {
                names: self.0.into_keys().map(Cow::into_owned).collect(),
            }))
        }
    }
}
