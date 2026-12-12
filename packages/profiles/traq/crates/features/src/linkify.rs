//! traQ V1 links URLs and email addresses and accepts scheme-less angle autolinks.
use std::sync::LazyLock;

use markdown_commonmark_contracts::{Link, LinkForm, Text};
use markdown_extensions_syntax::linkify::{LinkForm as RecognizedForm, Syntax};
use markdown_parser::{AnyPayload, Node, Span};

pub fn syntax() -> &'static markdown_extensions_syntax::linkify::Syntax {
    static SYNTAX: LazyLock<Syntax> = LazyLock::new(|| Syntax::new(make_link));

    &SYNTAX
}

fn make_link(
    form: RecognizedForm,
    destination: String,
    span: Span,
    label: String,
) -> (AnyPayload, Node) {
    let form = match form {
        RecognizedForm::Autolink => LinkForm::Autolink,
        RecognizedForm::Linkify => LinkForm::Linkify,
    };

    (
        AnyPayload::new(Link {
            destination,
            title: None,
            form,
        }),
        Node::leaf(span, Text { value: label }),
    )
}
