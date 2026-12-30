#![forbid(unsafe_code)]
pub mod delimiters;
pub mod inline;
pub mod url;

/// Context for block rules that cooperate with container parsers.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Interrupt {
    Paragraph,
    LazyContinuation,
    QuoteContinuation,
    Reference,
    BlockBody,
}
