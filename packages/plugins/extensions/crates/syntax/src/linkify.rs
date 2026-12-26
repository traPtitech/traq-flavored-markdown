use markdown_commonmark_contracts::{Link, LinkDestination, LinkForm, Text};
use markdown_parser::grammar::RuleId;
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

        let start = input.position + 1;
        let mut end = start;
        let source = input.source.text();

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

        let value = &source[start.get()..end.get()];

        let Some(destination) = recognize::destination(value) else {
            return Ok(None);
        };

        let span = input.source.source_span(start..end)?;
        let (payload, label) = make_link(LinkForm::Autolink, destination, span, value.into());

        Ok(Some(InlineMatch {
            end: end + 1,
            action: InlineAction::Node {
                syntax: input.source.syntax(
                    &[start..end],
                    &[
                        (
                            markdown_parser::syntax::MarkerKind::Open,
                            input.position..start,
                        ),
                        (markdown_parser::syntax::MarkerKind::Close, end..end + 1),
                    ],
                    budget,
                )?,
                payload,
                children: vec![label],
                inhibit_brackets: true,
            },
        }))
    })
    .identified_by(RuleId::new("extensions/linkify", "linkify"))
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
    .identified_by(RuleId::new("extensions/linkify", "linkify"))
}

/// Linkifies scheme URLs, scheme-relative URLs and email addresses, and extends
/// angle autolinks with scheme-less domains. Profiles can enable bare domains by TLD.
pub struct Syntax {
    pub plugin: SyntaxPlugin,
    pub inline: InlineRule,
    pub text: TextRule,
}

impl Syntax {
    pub fn new() -> Self {
        Self::with_bare_domains(&[])
    }

    pub fn with_bare_domains(tlds: &[&str]) -> Self {
        Self::with_tld_pattern(TldPattern::from_tlds(tlds.iter().copied()))
    }

    pub fn with_tld_pattern(tld_pattern: TldPattern) -> Self {
        let inline = inline_rule();
        let text = text_rule(recognize::bare_pattern(
            tld_pattern.into_regex_source().as_deref(),
        ));

        let mut plugin = SyntaxPlugin::new(&markdown_extensions_contracts::declarations().linkify);
        plugin.add(&inline);
        plugin.add(&text);

        Self {
            plugin,
            inline,
            text,
        }
    }
}

impl Default for Syntax {
    fn default() -> Self {
        Self::new()
    }
}
