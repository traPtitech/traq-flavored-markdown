//! traQ V1 links URLs and email addresses and accepts scheme-less angle autolinks.
use std::sync::LazyLock;

pub fn syntax() -> &'static markdown_extensions_syntax::linkify::Syntax {
    static SYNTAX: LazyLock<markdown_extensions_syntax::linkify::Syntax> =
        LazyLock::new(markdown_extensions_syntax::linkify::Syntax::new);

    &SYNTAX
}
