//! The traQ wire protocol shared by Wasm and native hosts. Each host owns its
//! grammar, input storage and the lifetime of its output and consumer caches.
#![forbid(unsafe_code)]

mod abi;
mod embedding;
pub mod limits;
pub use traq_markdown_nodes as nodes;

pub use abi::{
    ParserOptions, ProcessorOptions, SOURCE_TEXT_LAYOUT, SourceTextLayout, processing_error,
};

#[cfg(feature = "contracts")]
pub use abi::{PROJECTIONS, ProjectionContract, register_projection_schemas};
pub use embedding::ReferenceEmbeddingPlan;

#[cfg(feature = "runtime")]
pub mod binary;
#[cfg(feature = "runtime")]
mod grammar;
#[cfg(feature = "runtime")]
mod projections;
#[cfg(feature = "runtime")]
mod reply;

#[cfg(feature = "runtime")]
pub use grammar::{compile, parse, parse_with_syntax};
#[cfg(feature = "runtime")]
pub use projections::{DocumentProcessor, ProjectionConsumers, ProjectionPlan};
#[cfg(feature = "runtime")]
pub use reply::{Output, source};
