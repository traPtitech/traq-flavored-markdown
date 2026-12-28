//! The traQ wire protocol shared by Wasm and native hosts. Each host owns its
//! grammar, input storage and the lifetime of its output and consumer caches.
#![forbid(unsafe_code)]

mod abi;
pub mod limits;
mod node_catalog;
pub mod nodes;

pub use abi::{
    DocumentProjections, ProjectionOptions, SOURCE_TEXT_LAYOUT, SourceTextLayout, create_extractor,
    create_renderer, processing_error,
};

#[cfg(feature = "contracts")]
mod node_export;
#[cfg(feature = "contracts")]
pub use node_export::node_contracts;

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
