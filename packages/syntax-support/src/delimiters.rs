use markdown_parser::grammar::{Inline, RuleId};
use markdown_parser::rules::inline::{
    DelimiterPolicy, InlineAction, InlineInput, InlineMatch, InlineRule, Pairing,
};
use markdown_parser::source::ViewOffset;
use markdown_parser::{AnyPayload, ParseError, rules::Budget};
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
    if ch.is_ascii() {
        return ch.is_ascii_punctuation();
    }

    matches!(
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
    let prev_space = whitespace(prev);
    let next_space = whitespace(next);
    let prev_punctuation = !prev_space && punctuation(prev);
    let next_punctuation = !next_space && punctuation(next);

    let left = !next_space && (!next_punctuation || prev_space || prev_punctuation);
    let right = !prev_space && (!prev_punctuation || next_space || next_punctuation);

    (
        left && (marker != b'_' || !right || prev_punctuation),
        right && (marker != b'_' || !left || next_punctuation),
    )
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
    Ok(MarkerRun::scan(input, width, budget)?.and_then(|run| run.pair(policy)))
}

/// A contiguous run of the same ASCII byte, before assigning delimiter roles.
pub struct MarkerRun<'a> {
    source: &'a str,
    start: ViewOffset,
    end: ViewOffset,
    marker: u8,
    width: NonZeroUsize,
}

impl<'a> MarkerRun<'a> {
    pub fn scan(
        input: &InlineInput<'a>,
        width: NonZeroUsize,
        budget: &mut Budget,
    ) -> Result<Option<Self>, ParseError> {
        let source = input.source.text();
        let start = input.position;
        if input.tail().len() < width.get() {
            return Ok(None);
        }

        let marker = source.as_bytes()[start.get()];

        if !marker.is_ascii() {
            return Ok(None);
        }

        let mut end = start;

        while source.as_bytes().get(end.get()) == Some(&marker) {
            budget.spend(1)?;
            end += 1;
        }

        if end - start < width.get() {
            return Ok(None);
        }

        Ok(Some(Self {
            width,
            source,
            start,
            end,
            marker,
        }))
    }

    /// The end of the complete delimiters, excluding any partial suffix.
    pub fn matched_end(&self) -> ViewOffset {
        self.end - (self.end - self.start) % self.width.get()
    }

    /// Leave the last byte for another rule before computing flanking.
    pub fn reserve_last(&mut self) {
        if self.end > self.start {
            self.end = self.end - 1;
        }
    }

    pub fn pair(self, policy: DelimiterPolicy) -> Option<InlineMatch> {
        let end = self.matched_end();
        if end == self.start {
            return None;
        }

        let prev = self.source[..self.start.get()]
            .chars()
            .next_back()
            .unwrap_or(' ');
        let next = self.source[self.end.get()..].chars().next().unwrap_or(' ');
        let (open, close) = flanking(prev, next, self.marker);

        let pairing = Pairing {
            marker: self.marker,
            width: self.width,
            run_length: self.end - self.start,
            open,
            close,
            policy,
        };

        Some(InlineMatch {
            end,
            action: InlineAction::Delimiter(pairing),
        })
    }
}
