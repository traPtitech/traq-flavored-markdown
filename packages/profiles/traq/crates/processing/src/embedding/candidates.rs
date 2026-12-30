use super::{mentions, protected};
use markdown_ast::Span;
use markdown_commonmark_contracts::{CodeBlock, Image, InlineCode, Link, LinkForm, Text};
use markdown_traq_contracts::ReferenceKind;

#[derive(Debug, Clone, PartialEq)]
pub struct ReferenceEmbeddingCandidate {
    /// UTF-8 byte range in the original source.
    pub span: Span,
    pub raw: String,
    pub name: String,
    pub kind: ReferenceKind,
}

/// One marker and its longest possible match in the original source.
#[derive(Debug, Clone, Copy)]
pub struct ReferenceTarget<'a> {
    pub(super) start: usize,
    pub(super) raw: &'a str,
}

pub struct ReferencePrefix<'a> {
    pub raw: &'a str,
    pub name: String,
    pub kinds: &'static [ReferenceKind],
}

impl<'a> ReferenceTarget<'a> {
    pub fn start(self) -> usize {
        self.start
    }

    pub fn raw(self) -> &'a str {
        self.raw
    }

    pub fn prefixes(self) -> impl Iterator<Item = ReferencePrefix<'a>> {
        let marker = self.raw.chars().next().expect("target has a marker");
        let name = &self.raw[marker.len_utf8()..];
        let channel = matches!(marker, '#' | '＃');
        let mentions = (!channel)
            .then(|| mentions::prefixes(name))
            .into_iter()
            .flatten();

        channel
            .then_some((name, &[ReferenceKind::Channel][..]))
            .into_iter()
            .chain(mentions)
            .map(move |(prefix, kinds)| ReferencePrefix {
                raw: &self.raw[..marker.len_utf8() + prefix.len()],
                // Lowercasing can depend on the final character of a prefix.
                name: prefix.to_lowercase(),
                kinds,
            })
    }

    pub fn candidates(self) -> impl Iterator<Item = ReferenceEmbeddingCandidate> + 'a {
        self.prefixes().flat_map(move |prefix| {
            prefix
                .kinds
                .iter()
                .map(move |&kind| ReferenceEmbeddingCandidate {
                    span: Span {
                        start: self.start,
                        end: self.start + prefix.raw.len(),
                    },
                    raw: prefix.raw.into(),
                    name: prefix.name.clone(),
                    kind,
                })
        })
    }
}

pub fn candidates(
    document: &markdown_ast::Document,
) -> crate::Result<Vec<ReferenceEmbeddingCandidate>> {
    Ok(target_spans(document)?
        .into_iter()
        .flat_map(|span| {
            ReferenceTarget {
                start: span.start,
                raw: &document.source()[span.start..span.end],
            }
            .candidates()
        })
        .collect())
}

pub(super) fn target_spans(document: &markdown_ast::Document) -> crate::Result<Vec<Span>> {
    markdown_extractor::collect(document, EmbeddingSpans::default())
}

#[derive(Default)]
pub(crate) struct EmbeddingSpans {
    candidates: Vec<Span>,
    visible: Vec<Span>,
    boundaries: Vec<Span>,
}

impl<'a> markdown_extractor::Collector<'a> for EmbeddingSpans {
    type Output = Vec<Span>;
    type Scope = bool;
    type Error = crate::Error;

    fn initial(&self) -> bool {
        true
    }

    fn observe(
        &mut self,
        context: markdown_extractor::AnalysisContext<'a>,
        allow_embedding: &bool,
    ) -> crate::Result<bool> {
        if !allow_embedding {
            return Ok(false);
        }

        let node = context.visit.node;

        if let Some(link) = node.payload::<Link>() {
            // Formatting can split a bare URL. An unmatched ')' ends it unambiguously.
            if link.form != LinkForm::Linkify || context.source[node.span().end..].starts_with(')')
            {
                self.boundaries.push(node.span());
            } else {
                // A linkified domain can complete an email without contributing candidates.
                self.visible.push(node.span());
            }

            return Ok(false);
        }

        if node.payload::<Image>().is_some()
            || node.payload::<InlineCode>().is_some()
            || node.payload::<CodeBlock>().is_some()
        {
            self.boundaries.push(node.span());
            return Ok(false);
        }

        if node.payload::<Text>().is_some() {
            let span = node.span();
            self.visible.push(span);

            if context.text().contains(['@', '＠', '#', '＃']) {
                self.candidates.push(span);
            }
        }

        Ok(true)
    }

    fn finish(self, source: &'a str) -> crate::Result<Vec<Span>> {
        let mut targets = Vec::new();

        if self.candidates.is_empty() {
            return Ok(targets);
        }

        let mut protected = protected::ranges(source, &self.boundaries, &self.visible)
            .into_iter()
            .peekable();

        for span in self.candidates {
            collect(source, span, &mut targets, |position| {
                while protected.peek().is_some_and(|range| range.end <= position) {
                    protected.next();
                }

                protected
                    .peek()
                    .is_some_and(|range| range.contains(&position))
            });
        }

        Ok(targets)
    }
}

fn collect(
    source: &str,
    Span { start, end }: Span,
    result: &mut Vec<Span>,
    mut is_protected: impl FnMut(usize) -> bool,
) {
    let text = &source[start..end];
    let mut escaped = false;

    for (offset, marker) in text.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }

        if marker == '\\' {
            escaped = true;
            continue;
        }

        if !matches!(marker, '@' | '＠' | '#' | '＃') {
            continue;
        }

        let position = start + offset;
        if is_protected(position) {
            continue;
        }

        let name_start = position + marker.len_utf8();
        let tail = &source[name_start..end];

        let length = if matches!(marker, '#' | '＃') {
            // A numeric HTML entity remains authored text, not a channel name.
            if source[..position].ends_with('&') {
                continue;
            }

            tail.bytes()
                .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'/'))
                .count()
        } else {
            if source[..position].ends_with(':') {
                continue;
            }

            mentions::longest(tail).len()
        };

        if length > 0 {
            result.push(Span {
                start: position,
                end: name_start + length,
            });
        }
    }
}
