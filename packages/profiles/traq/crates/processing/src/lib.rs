//! traQ processing presets, composed without a parser or AST codec dependency.
#![forbid(unsafe_code)]

mod edits;
pub mod embedding;
mod error;
pub mod extraction;
mod links;
pub mod presets;
pub mod rendering;

pub use error::{Error, ErrorCategory};
pub use links::MAX_ORIGIN_BYTES;
pub use markdown_traq_extraction::{EmbeddedInfo, EmbeddedKind, References};
pub type Result<T> = std::result::Result<T, Error>;
