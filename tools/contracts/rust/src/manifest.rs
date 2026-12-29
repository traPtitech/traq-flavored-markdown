use crate::{ContractSchema, StructureContract};
use markdown_runtime_frame::{DOCUMENT_FORMAT, DocumentFormat, Layout};
use schemars::{JsonSchema, generate::Contract};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, btree_map::Entry};

#[derive(Debug, Serialize)]
pub struct NodeContract {
    pub group: String,
    pub schema: ContractSchema,
    pub structure: StructureContract,
}

#[derive(Debug, Serialize)]
pub struct NodeManifest {
    pub nodes: BTreeMap<String, NodeContract>,
}

/// The node definitions and their binary kind IDs are resolved as a unit.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedNodes {
    nodes: BTreeMap<String, NodeContract>,
    payload_layout: Vec<(String, Layout)>,
}

impl NodeManifest {
    pub fn resolve(self) -> crate::Result<ResolvedNodes> {
        let payload_layout = crate::payload_layout(&self.nodes)?;

        Ok(ResolvedNodes {
            nodes: self.nodes,
            payload_layout,
        })
    }
}

impl ResolvedNodes {
    pub fn payload_layout(&self) -> &[(String, Layout)] {
        &self.payload_layout
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Provenance {
    pub source_fingerprint: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DocumentLimits {
    pub source_bytes: usize,
    pub payload_bytes: usize,
    pub nodes: usize,
    pub depth: usize,
}

impl From<markdown_ast::ValidationLimits> for DocumentLimits {
    fn from(limits: markdown_ast::ValidationLimits) -> Self {
        Self {
            source_bytes: limits.source_bytes,
            payload_bytes: limits.payload_bytes,
            nodes: limits.nodes,
            depth: limits.depth,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreContract {
    pub document_format: &'static DocumentFormat,
    pub limits: DocumentLimits,
}

impl Default for CoreContract {
    fn default() -> Self {
        Self {
            document_format: &DOCUMENT_FORMAT,
            limits: markdown_ast::ValidationLimits::default().into(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Projection {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<String>,
    pub result: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Operation {
    #[serde(flatten)]
    export: WasmExport,
    pub input: Input,
    pub result: Output,
    pub configuration: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request_schema: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub response_schema: Option<String>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub projections: BTreeMap<String, Projection>,
    pub native: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Input {
    Text,
    Json,
    Document,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Output {
    Configuration,
    Document,
    Extraction,
    Text,
    Processing,
    Syntax,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WasmType {
    I32,
}

#[derive(Debug, Serialize)]
pub struct WasmExport {
    #[serde(rename = "export")]
    name: &'static str,
    params: &'static [WasmType],
    #[serde(skip)]
    results: &'static [WasmType],
}

impl WasmExport {
    pub const fn new(
        name: &'static str,
        params: &'static [WasmType],
        results: &'static [WasmType],
    ) -> Self {
        Self {
            name,
            params,
            results,
        }
    }

    pub fn check_signature(
        &self,
        role: &str,
        params: &[WasmType],
        results: &[WasmType],
    ) -> crate::Result<()> {
        if self.params != params || self.results != results {
            return Err(format!(
                "{role}: expected {params:?} -> {results:?}, got {} {:?} -> {:?}",
                self.name, self.params, self.results
            )
            .into());
        }

        Ok(())
    }

    pub fn operation(self, input: Input, result: Output) -> Operation {
        Operation {
            export: self,
            input,
            result,
            configuration: matches!(result, Output::Configuration),
            request_schema: None,
            response_schema: None,
            projections: BTreeMap::new(),
            native: false,
        }
    }

    fn signature(&self) -> Signature {
        Signature {
            params: self.params.to_vec(),
            results: self.results.to_vec(),
        }
    }
}

/// Collects the Wasm value types represented by Rust export signatures.
#[macro_export]
macro_rules! wasm_export_descriptors {
    ($(fn $name:ident($($arg:ident: $param:ident),*) -> $result:ident;)*) => {
        $(
            pub(super) const fn $name() -> $crate::WasmExport {
                $crate::WasmExport::new(
                    stringify!($name),
                    &[$($crate::wasm_export_descriptors!(@type $param)),*],
                    &[$crate::wasm_export_descriptors!(@type $result)],
                )
            }
        )*
    };
    (@type u32) => { $crate::WasmType::I32 };
    (@type i32) => { $crate::WasmType::I32 };
}

impl Operation {
    pub(crate) fn validate(
        &self,
        path: &str,
        exports: &BTreeMap<String, Signature>,
    ) -> crate::Result<()> {
        if self.configuration != matches!(self.result, Output::Configuration) {
            return Err(format!("{path}.configuration: inconsistent operation result").into());
        }

        let name = self.export.name;
        let Some(signature) = exports.get(name) else {
            return Err(format!("{path}.export: missing export {name}").into());
        };

        if signature.params != self.export.params
            || signature.results != self.export.results
            || signature.results != [WasmType::I32]
        {
            return Err(format!("{path}.export: invalid signature for {name}").into());
        }

        Ok(())
    }

    #[must_use]
    pub fn request_schema(mut self, name: &str) -> Self {
        self.request_schema = Some(name.into());
        self
    }

    #[must_use]
    pub fn response_schema(mut self, name: &str) -> Self {
        self.response_schema = Some(name.into());
        self
    }

    #[must_use]
    pub fn projection(mut self, kind: &str, options: Option<&str>, result: &str) -> Self {
        let projection = Projection {
            options: options.map(String::from),
            result: result.into(),
        };
        assert!(
            self.projections.insert(kind.into(), projection).is_none(),
            "duplicate projection {kind}"
        );
        self
    }

    #[must_use]
    pub fn native(mut self) -> Self {
        self.native = true;
        self
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Signature {
    pub params: Vec<WasmType>,
    pub results: Vec<WasmType>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParseModes {
    pub document: u32,
    pub inline: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AbiContract {
    pub parse_modes: ParseModes,
    pub operations: BTreeMap<String, Operation>,
    pub exports: BTreeMap<String, Signature>,
    pub error: ContractSchema,
}

impl AbiContract {
    pub fn buffered<'a>(
        parse_modes: ParseModes,
        error: ContractSchema,
        transport: impl IntoIterator<Item = WasmExport>,
        operations: impl IntoIterator<Item = (&'a str, Operation)>,
    ) -> crate::Result<Self> {
        let mut abi = Self {
            parse_modes,
            error,
            operations: BTreeMap::new(),
            exports: BTreeMap::new(),
        };

        for export in transport {
            abi.add_export(&export)?;
        }

        abi.with_operations(operations)
    }

    pub fn with_operations<'a>(
        mut self,
        operations: impl IntoIterator<Item = (&'a str, Operation)>,
    ) -> crate::Result<Self> {
        for (name, operation) in operations {
            self.add_export(&operation.export)?;

            if self.operations.insert(name.into(), operation).is_some() {
                return Err(format!("duplicate ABI operation: {name}").into());
            }
        }

        Ok(self)
    }

    fn add_export(&mut self, export: &WasmExport) -> crate::Result<()> {
        if self
            .exports
            .insert(export.name.into(), export.signature())
            .is_some()
        {
            return Err(format!("duplicate ABI export: {}", export.name).into());
        }

        Ok(())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Request,
    Response,
}

#[derive(Debug, Serialize)]
pub struct OperationSchema {
    #[serde(flatten)]
    pub schema: ContractSchema,
    pub directions: BTreeSet<Direction>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParserContract {
    pub document_format: &'static DocumentFormat,
    pub abi: AbiContract,
    pub schemas: BTreeMap<String, OperationSchema>,
    pub grammar_catalog: ContractSchema,
}

impl ParserContract {
    pub fn new(abi: AbiContract, grammar_catalog: ContractSchema) -> Self {
        Self {
            document_format: &DOCUMENT_FORMAT,
            abi,
            schemas: BTreeMap::new(),
            grammar_catalog,
        }
    }

    pub fn request<T: JsonSchema>(&mut self, name: &str) -> crate::Result<()> {
        self.register::<T>(name, Direction::Request)
    }

    pub fn response<T: JsonSchema>(&mut self, name: &str) -> crate::Result<()> {
        self.register::<T>(name, Direction::Response)
    }

    fn register<T: JsonSchema>(&mut self, name: &str, direction: Direction) -> crate::Result<()> {
        let contract = match direction {
            Direction::Request => Contract::Deserialize,
            Direction::Response => Contract::Serialize,
        };

        let path = format!("$.schemas.{name}");
        let schema = ContractSchema::of::<T>(contract, &path, Some(name))?;

        match self.schemas.entry(name.into()) {
            Entry::Vacant(entry) => {
                entry.insert(OperationSchema {
                    schema,
                    directions: BTreeSet::from([direction]),
                });
            }
            Entry::Occupied(mut entry) => {
                let previous = entry.get_mut();
                if previous.directions.contains(&direction) {
                    return Err(format!("{path}: duplicate {direction:?} registration").into());
                }

                if previous.schema != schema {
                    return Err(format!("{path}: conflicting contract {name}").into());
                }

                previous.directions.insert(direction);
            }
        }

        Ok(())
    }
}

#[derive(Debug, Serialize)]
pub struct GrammarCatalogContract {
    pub schema: ContractSchema,
    pub value: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactContract<Limits, SourceText> {
    pub document_format: &'static DocumentFormat,
    pub source_text: SourceText,
    pub processing_operations: Vec<&'static str>,
    pub processing_limits: BTreeMap<&'static str, u32>,
    pub contract_id: String,
    pub provenance: Provenance,
    pub abi: AbiContract,
    pub processing: BTreeMap<String, OperationSchema>,
    pub grammar_catalog: GrammarCatalogContract,
    pub limits: Limits,
    #[serde(flatten)]
    pub payloads: ResolvedNodes,
}
