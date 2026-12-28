use markdown_parser::grammar::{Inline, RuleId};
use markdown_parser::rules::inline::{
    DelimiterPolicy, InlineAction, InlineInput, InlineMatch, InlineRule, Pairing,
};
use markdown_parser::{AnyPayload, NodeInput, ParseError, Span, rules::Budget, syntax::MarkerKind};
use std::num::NonZeroUsize;

use unicode_general_category::{GeneralCategory as G, get_general_category};

pub fn whitespace(ch: char) -> bool {
    matches!(
        ch,
        '\t'..='\r'
            | ' '
            | '\u{a0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200a}'
            | '\u{202f}'
            | '\u{205f}'
            | '\u{3000}'
    )
}

pub fn punctuation(ch: char) -> bool {
    ch.is_ascii_punctuation()
        || matches!(
            get_general_category(ch),
            G::ConnectorPunctuation
                | G::DashPunctuation
                | G::OpenPunctuation
                | G::ClosePunctuation
                | G::InitialPunctuation
                | G::FinalPunctuation
                | G::OtherPunctuation
                | G::MathSymbol
                | G::CurrencySymbol
                | G::ModifierSymbol
                | G::OtherSymbol
        )
}

fn flanking(prev: char, next: char, marker: u8) -> (bool, bool) {
    let left = !whitespace(next) && (!punctuation(next) || whitespace(prev) || punctuation(prev));
    let right = !whitespace(prev) && (!punctuation(prev) || whitespace(next) || punctuation(next));

    (
        left && (marker != b'_' || !right || punctuation(prev)),
        right && (marker != b'_' || !left || punctuation(next)),
    )
}

fn angle_content<'a>(tail: &'a str, budget: &mut Budget) -> Result<Option<&'a str>, ParseError> {
    let Some(content) = tail.strip_prefix('<') else {
        return Ok(None);
    };

    for (index, byte) in content.bytes().enumerate() {
        if byte == b'>' {
            return Ok(Some(&content[..index]));
        }

        // Failed candidates also consume work, including the first invalid byte.
        budget.spend(1)?;

        if byte <= b' ' || byte == b'<' {
            return Ok(None);
        }
    }

    Ok(None)
}

/// Match `<...>` with a plugin-defined destination policy and label.
pub fn angle_autolink(
    input: &InlineInput<'_>,
    budget: &mut Budget,
    recognize: impl FnOnce(&str, Span) -> Option<(AnyPayload, NodeInput)>,
) -> Result<Option<InlineMatch>, ParseError> {
    let Some(value) = angle_content(input.tail(), budget)? else {
        return Ok(None);
    };

    let start = input.position + 1;
    let end = start + value.len();
    let span = input.source.source_span(start..end)?;

    let Some((payload, label)) = recognize(value, span) else {
        return Ok(None);
    };

    let syntax = input.source.syntax(
        &[start..end],
        &[
            (MarkerKind::Open, input.position..start),
            (MarkerKind::Close, end..end + 1),
        ],
        budget,
    )?;

    Ok(Some(InlineMatch {
        end: end + 1,
        action: InlineAction::Node {
            syntax,
            payload,
            children: vec![label],
            inhibit_brackets: true,
        },
    }))
}

/// Construct a fixed-width extension using CommonMark flanking and pairing.
/// Zero-width delimiters cannot be configured.
///
/// ```compile_fail,E0308
/// use markdown_syntax::delimiters::paired_rule;
/// use markdown_parser::grammar::RuleId;
/// let rule = paired_rule(b"~", RuleId::new("app", "custom"), 0, || unreachable!());
/// ```
pub fn paired_rule(
    markers: &'static [u8],
    id: RuleId<Inline>,
    width: NonZeroUsize,
    make: fn() -> AnyPayload,
) -> InlineRule {
    InlineRule::new(markers, move |input, budget| {
        paired(input, budget, width, DelimiterPolicy::simple(make))
    })
    .identified_by(id)
}

/// CommonMark-style flanking reused by paired extensions; odd suffixes remain.
pub fn paired(
    input: &InlineInput<'_>,
    budget: &mut Budget,
    width: NonZeroUsize,
    policy: DelimiterPolicy,
) -> Result<Option<InlineMatch>, ParseError> {
    let source = &input.source.text();
    let pos = input.position;
    let marker = source.as_bytes()[pos.get()];
    if !marker.is_ascii() {
        return Ok(None);
    }

    let mut end = pos;

    while source.as_bytes().get(end.get()) == Some(&marker) {
        budget.spend(1)?;
        end += 1;
    }

    let length = end - pos;
    if length < width.get() {
        return Ok(None);
    }

    let prev = source[..pos.get()].chars().next_back().unwrap_or(' ');
    let next = source[end.get()..].chars().next().unwrap_or(' ');
    let (open, close) = flanking(prev, next, marker);

    let pairing = Pairing {
        marker,
        width,
        run_length: length,
        open,
        close,
        policy,
    };

    Ok(Some(InlineMatch {
        end: pos + length / width.get() * width.get(),
        action: InlineAction::Delimiter(pairing),
    }))
}
