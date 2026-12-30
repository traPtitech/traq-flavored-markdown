use crate::rules;
use markdown_commonmark_contracts::{Link, LinkDestination, LinkForm, Text};
use markdown_parser::grammar::SyntaxPlugin;
use markdown_parser::rules::inline::{InlineAction, InlineMatch, InlineRule, TextMatch, TextRule};
use markdown_parser::{AnyPayload, NodeInput, Span};
use regex::Regex;

mod path;
mod recognize;
mod tld;

pub use tld::TldPattern;

fn make_link(
    form: LinkForm,
    destination: LinkDestination,
    span: Span,
    label: String,
) -> (AnyPayload, NodeInput) {
    (
        AnyPayload::new(Link {
            destination,
            title: None,
            form,
        }),
        NodeInput::leaf(span, Text { value: label }),
    )
}

fn inline_rule() -> InlineRule {
    InlineRule::new(b"<hHfF/", |input, budget| {
        if !input.tail().starts_with('<') {
            if input.inside_brackets
                || !["http://", "https://", "ftp://", "//"]
                    .iter()
                    .any(|prefix| {
                        input
                            .tail()
                            .get(..prefix.len())
                            .is_some_and(|value| value.eq_ignore_ascii_case(prefix))
                    })
            {
                return Ok(None);
            }

            let Some(found) =
                recognize::bare_at(input.source.text(), input.position.get(), budget)?
            else {
                return Ok(None);
            };

            let range = input.source.range(found.start..found.end)?;
            let span = input.source.source_span(range.clone())?;
            let (payload, label) =
                make_link(LinkForm::Linkify, found.destination, span, found.label);

            return Ok(Some(InlineMatch {
                end: range.end,
                action: InlineAction::Node {
                    syntax: None,
                    payload,
                    children: vec![label],
                    inhibit_brackets: false,
                },
            }));
        }

        markdown_syntax::delimiters::angle_autolink(input, budget, |value, span| {
            let destination = recognize::destination(value)?;

            Some(make_link(
                LinkForm::Autolink,
                destination,
                span,
                value.into(),
            ))
        })
    })
    .identified_by(rules::INLINE_LINKIFY)
}

fn text_rule(pattern: Regex) -> TextRule {
    TextRule::new(move |input, matches| {
        let text = input.text();
        let mut occupied = 0;

        for candidate in pattern.captures_iter(text) {
            let authority = candidate.get_match();

            if authority.start() < occupied {
                continue;
            }

            matches.spend(authority.len())?;
            let Some(found) =
                recognize::bare_match(text, candidate, 0, |work| matches.spend(work))?
            else {
                continue;
            };

            occupied = found.end;

            if input.after_decoded_text && found.start == 0 {
                continue;
            }

            let start = input.range.start + found.start;
            let end = input.range.start + found.end;
            let span = input.source.source_span(start..end)?;
            let (payload, label) =
                make_link(LinkForm::Linkify, found.destination, span, found.label);

            matches.emit(TextMatch {
                start,
                end,
                payload,
                children: vec![label],
            })?;
        }

        Ok(())
    })
    .identified_by(rules::TEXT_LINKIFY)
}

/// Use the default TLD list and Punycode endings for bare domains.
pub fn plugin() -> &'static SyntaxPlugin {
    static PLUGIN: std::sync::LazyLock<SyntaxPlugin> =
        std::sync::LazyLock::new(|| with_tld_pattern(TldPattern::default()));

    &PLUGIN
}

/// An empty TLD list disables bare domains while retaining URLs and email addresses.
pub fn with_tld_pattern(pattern: TldPattern) -> SyntaxPlugin {
    let mut plugin = SyntaxPlugin::new(&markdown_extensions_contracts::declarations().linkify);
    plugin.add(inline_rule());
    plugin.add(text_rule(recognize::bare_pattern(
        pattern.into_regex_source().as_deref(),
    )));

    plugin
}
