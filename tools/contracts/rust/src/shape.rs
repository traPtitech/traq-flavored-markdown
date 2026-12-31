use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeSet;

/// A root and its local definitions, checked before the graph is exposed.
#[derive(Debug, PartialEq, Serialize)]
pub struct ContractSchema {
    #[serde(flatten)]
    pub(crate) root: ContractDefinition,
    pub(crate) definitions: Vec<ContractDefinition>,
    #[serde(skip)]
    pub(crate) referenced: BTreeSet<String>,
}

impl ContractSchema {
    pub fn root(&self) -> &ContractDefinition {
        &self.root
    }

    pub fn definitions(&self) -> &[ContractDefinition] {
        &self.definitions
    }

    pub(crate) fn definition(&self, name: &str) -> &ContractDefinition {
        std::iter::once(&self.root)
            .chain(&self.definitions)
            .find(|item| item.name == name)
            .expect("resolved local definition")
    }

    pub(crate) fn required_field(&self, name: &str) -> Option<&ContractShape> {
        let ContractShape::Object { fields } = self.target(&self.root.shape) else {
            return None;
        };

        let field = fields
            .iter()
            .find(|field| field.name == name && field.required)?;

        Some(self.target(&field.shape))
    }

    fn target<'a>(&'a self, mut shape: &'a ContractShape) -> &'a ContractShape {
        while let ContractShape::Reference { name } = shape {
            shape = &self.definition(name).shape;
        }

        shape
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub struct ContractDefinition {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub shape: ContractShape,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct ContractField {
    pub name: String,
    pub required: bool,
    pub shape: ContractShape,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default: Option<Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum IntegerFormat {
    Uint8,
    Uint16,
    Uint32,
}

impl IntegerFormat {
    pub(crate) fn maximum(self) -> u32 {
        match self {
            Self::Uint8 => u8::MAX.into(),
            Self::Uint16 => u16::MAX.into(),
            Self::Uint32 => u32::MAX,
        }
    }
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ContractShape {
    Reference {
        name: String,
    },
    String {
        #[serde(skip_serializing_if = "Option::is_none")]
        min_length: Option<u64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        max_length: Option<u64>,
    },
    Boolean,
    Integer {
        format: IntegerFormat,
        min: u32,
        max: u32,
    },
    Number {
        min: f64,
        max: f64,
    },
    Literal {
        value: String,
    },
    Enum {
        values: Vec<String>,
    },
    Nullable {
        inner: Box<Self>,
    },
    Array {
        items: Box<Self>,
        #[serde(skip_serializing_if = "Option::is_none")]
        min_items: Option<u64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        max_items: Option<u64>,
    },
    Object {
        fields: Vec<ContractField>,
    },
    Union {
        variants: Vec<Self>,
        discriminator: String,
    },
}
