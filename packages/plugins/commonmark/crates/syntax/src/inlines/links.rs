use super::{
    destination::{ParsedDestination, destination},
    url,
};
use crate::references;
use markdown_commonmark_contracts::{LinkDestination, LinkDestinationKind, LinkForm};

use markdown_parser::AnyPayload;
use markdown_parser::NodeInput;
use markdown_parser::ParseError;
use markdown_parser::rules::Budget;
use markdown_parser::rules::inline::InlineAction;
use markdown_parser::rules::inline::InlineInput;
use markdown_parser::rules::inline::InlineMatch;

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

    let source = input.source.text();
    let direct = destination(source, (pos + 1).get(), budget)?;
    let image = bracket.tag == IMAGE;

    let ParsedDestination { end, target, title } = if let Some(direct) = direct {
        direct
    } else {
        let Some(reference) =
            reference_target(input, source, pos.get(), bracket.label_start.get(), budget)?
        else {
            return Ok(discard());
        };

        reference
    };

    let payload = if image {
        AnyPayload::new(markdown_commonmark_contracts::Image {
            destination: target.url,
            title,
            label_source: source[bracket.label_start.get()..pos.get()].into(),
        })
    } else {
        AnyPayload::new(markdown_commonmark_contracts::Link {
            destination: target,
            title,
            form: LinkForm::Explicit,
        })
    };

    Ok(Some(InlineMatch {
        end: input.source.offset(end)?,
        action: InlineAction::CloseBracket {
            syntax: None,
            payload,
            inhibit_brackets: !image,
        },
    }))
}

fn reference_target(
    input: &InlineInput<'_>,
    source: &str,
    pos: usize,
    label_start: usize,
    budget: &mut Budget,
) -> Result<Option<ParsedDestination>, ParseError> {
    let mut label = &source[label_start..pos];
    let mut end = pos + 1;

    if let Some(close) = references::label_end(&source[end..]) {
        let explicit = &source[end + 1..end + close];

        if !explicit.is_empty() {
            label = explicit;
        }

        end += close + 1;
    }

    let Some((target, title)) = input
        .state::<references::ReferenceMap>()
        .and_then(|map| map.get(label))
    else {
        return Ok(None);
    };

    budget.reserve_payload(
        target
            .url
            .len()
            .saturating_add(title.as_ref().map_or(0, String::len)),
    )?;

    Ok(Some(ParsedDestination {
        end,
        target: target.clone(),
        title: title.clone(),
    }))
}

pub fn autolink(
    input: &InlineInput<'_>,
    budget: &mut Budget,
) -> Result<Option<InlineMatch>, ParseError> {
    let source = &input.source.text();
    let pos = input.position;

    let mut end = pos + 1;

    while end.get() < source.len() && source.as_bytes()[end.get()] != b'>' {
        budget.spend(1)?;

        if source.as_bytes()[end.get()] <= 32 || source.as_bytes()[end.get()] == b'<' {
            return Ok(None);
        }

        end += 1;
    }

    if end.get() == source.len() {
        return Ok(None);
    }

    let value = &source[(pos + 1).get()..end.get()];
    let email = email(value);

    if !email && !valid_scheme(value) {
        return Ok(None);
    }

    let (kind, destination) = if email {
        (LinkDestinationKind::Email, format!("mailto:{value}"))
    } else {
        (LinkDestinationKind::Absolute, value.into())
    };

    let children = vec![NodeInput::leaf(
        input.source.source_span(pos + 1..end)?,
        markdown_commonmark_contracts::Text {
            value: url::label(value),
        },
    )];

    Ok(Some(InlineMatch {
        end: end + 1,
        action: InlineAction::Node {
            syntax: input.source.syntax(
                &[pos + 1..end],
                &[
                    (markdown_parser::syntax::MarkerKind::Open, pos..pos + 1),
                    (markdown_parser::syntax::MarkerKind::Close, end..end + 1),
                ],
                budget,
            )?,
            payload: AnyPayload::new(markdown_commonmark_contracts::Link {
                destination: LinkDestination {
                    kind,
                    url: url::encode(&destination),
                },
                title: None,
                form: LinkForm::Autolink,
            }),
            children,
            inhibit_brackets: true,
        },
    }))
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
