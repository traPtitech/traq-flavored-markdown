//! Binary fields and composite replies shared by all runtime profiles.
mod layout;
mod reader;
mod reply;
mod syntax;
mod writer;

pub use layout::{ElementBudget, PayloadCodec};
pub use reader::Reader;
pub use reply::{ReplyDocument, ReplyEncoder};
pub use writer::Writer;

use crate::{Error, ErrorCode};
type Result<T> = std::result::Result<T, Error>;

pub fn invalid() -> Error {
    Error::new(ErrorCode::InvalidDocument, "invalid binary document")
}
