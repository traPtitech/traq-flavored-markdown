use crate::destination::{self, Destination};
use crate::references;
use markdown_commonmark_contracts::{LinkDestination, LinkDestinationKind, LinkForm};
use markdown_syntax::url;

use markdown_parser::AnyPayload;
use markdown_parser::NodeInput;
use markdown_parser::ParseError;
use markdown_parser::rules::Budget;
use markdown_parser::rules::inline::InlineAction;
use markdown_parser::rules::inline::InlineInput;
use markdown_parser::rules::inline::InlineMatch;
use markdown_parser::source::ViewOffset;

const LINK: &str = "commonmark/link";
const IMAGE: &str = "commonmark/image";
const LITERAL: &str = "commonmark/image/literal";

fn open(input: &InlineInput<'_>, tag: &'static str, width: usize) -> InlineMatch {
    InlineMatch {
        end: input.position + width,
        action: InlineAction::OpenBracket {
            tag,
            inhibit_on_inner: tag == LINK,
        },
    }
}

pub fn link(
    input: &InlineInput<'_>,
    _budget: &mut Budget,
) -> Result<Option<InlineMatch>, ParseError> {
    Ok(input.tail().starts_with('[').then(|| open(input, LINK, 1)))
}

pub fn image(
    input: &InlineInput<'_>,
    _budget: &mut Budget,
) -> Result<Option<InlineMatch>, ParseError> {
    if input.tail().starts_with("![") {
        return Ok(Some(open(input, IMAGE, 2)));
    }

    // When the link opener is absent, paired brackets in an image label
    // still protect the outer image from a premature close.
    if input.tail().starts_with('[')
        && input
            .bracket
            .is_some_and(|bracket| matches!(bracket.tag, IMAGE | LITERAL))
    {
        return Ok(Some(open(input, LITERAL, 1)));
    }

    Ok(None)
}

pub fn close(
    input: &InlineInput<'_>,
    budget: &mut Budget,
) -> Result<Option<InlineMatch>, ParseError> {
    let Some(bracket) = input.bracket else {
        return Ok(None);
    };

    if !input.tail().starts_with(']') || !matches!(bracket.tag, LINK | IMAGE | LITERAL) {
        return Ok(None);
    }

    let pos = input.position;
    let discard = || {
        Some(InlineMatch {
            end: pos + 1,
            action: InlineAction::DiscardBracket,
        })
    };

    if !bracket.active || bracket.tag == LITERAL {
        return Ok(discard());
    }

    let direct = destination::inline(input.source.cursor(pos + 1, budget)?)?;

    let (end, Destination { target, title }) = if let Some(direct) = direct {
        direct
    } else {
        let Some(reference) = reference_target(input, bracket.label_start, budget)? else {
            return Ok(discard());
        };

        reference
    };

    let image = bracket.tag == IMAGE;
    let payload = if image {
        AnyPayload::new(markdown_commonmark_contracts::Image {
            destination: target.url,
            title,
            label_source: input.source[bracket.label_start..pos].into(),
        })
    } else {
        AnyPayload::new(markdown_commonmark_contracts::Link {
            destination: target,
            title,
            form: LinkForm::Explicit,
        })
    };

    Ok(Some(InlineMatch {
        end,
        action: InlineAction::CloseBracket {
            syntax: None,
            payload,
            inhibit_brackets: !image,
        },
    }))
}

fn reference_target(
    input: &InlineInput<'_>,
    label_start: ViewOffset,
    budget: &mut Budget,
) -> Result<Option<(ViewOffset, Destination)>, ParseError> {
    let Some(map) = input.state::<references::ReferenceMap>() else {
        return Ok(None);
    };

    let after = input.position + 1;
    let mut cursor = input.source.cursor(after, budget)?;
    let shortcut = &input.source[label_start..input.position];

    let (label, end) = match references::label(&mut cursor)? {
        Some("") => (shortcut, cursor.position()),
        Some(explicit) => (explicit, cursor.position()),
        None => (shortcut, after),
    };

    Ok(map.get(label, budget)?.map(|target| (end, target)))
}

pub fn autolink(
    input: &InlineInput<'_>,
    budget: &mut Budget,
) -> Result<Option<InlineMatch>, ParseError> {
    markdown_syntax::inline::angle_autolink(input, budget, |value, span| {
        let (kind, url) = if email(value) {
            (
                LinkDestinationKind::Email,
                url::encode(&format!("mailto:{value}")),
            )
        } else if valid_scheme(value) {
            (LinkDestinationKind::Absolute, url::encode(value))
        } else {
            return None;
        };

        let link = markdown_commonmark_contracts::Link {
            destination: LinkDestination { kind, url },
            title: None,
            form: LinkForm::Autolink,
        };

        let label = markdown_commonmark_contracts::Text {
            value: url::label(value),
        };

        Some((AnyPayload::new(link), NodeInput::leaf(span, label)))
    })
}

fn valid_scheme(value: &str) -> bool {
    url::scheme(value).is_some_and(|scheme| (2..=32).contains(&scheme.len()))
}

fn email(value: &str) -> bool {
    static EMAIL: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$").expect("valid regular expression")
    });

    EMAIL.is_match(value)
}
