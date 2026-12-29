//! Shared messages and resource limits for Markdown runtimes.
#![forbid(unsafe_code)]

pub mod binary;
pub mod document;
pub mod limits;
mod messages;
pub mod projection;
#[cfg(feature = "contracts")]
pub mod source_syntax;

pub use messages::{Diagnostic, Error, ErrorCode, ErrorSpan, ParseMode, describe_error, wire_span};
