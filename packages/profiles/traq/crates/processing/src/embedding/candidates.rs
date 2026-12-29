use super::{mentions, urls};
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

/// Find unresolved reference names and their ranges in the original Markdown.
pub fn candidates(
    document: &markdown_ast::Document,
) -> crate::Result<Vec<ReferenceEmbeddingCandidate>> {
    let mut collector = CandidateCollector::default();
    markdown_extractor::collect(document, &mut collector)?;

    let mut candidates = collector.candidates;
    candidates.sort_by_key(|candidate| candidate.span.start);
    urls::exclude_url_candidates(document.source(), &collector.boundaries, &mut candidates);

    Ok(candidates)
}

#[derive(Default)]
struct CandidateCollector {
    candidates: Vec<ReferenceEmbeddingCandidate>,
    boundaries: Vec<Span>,
}

impl<'a> markdown_extractor::Collector<'a> for CandidateCollector {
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
            collect(
                context.source,
                node.span().start,
                node.span().end,
                &mut self.candidates,
            );
        }

        Ok(true)
    }
}

fn collect(source: &str, start: usize, end: usize, result: &mut Vec<ReferenceEmbeddingCandidate>) {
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
        let name_start = position + marker.len_utf8();
        let tail = &source[name_start..end];

        let mut emit = |kind, name: &str| {
            let end = name_start + name.len();

            result.push(ReferenceEmbeddingCandidate {
                span: Span {
                    start: position,
                    end,
                },
                raw: source[position..end].into(),
                name: name.to_lowercase(),
                kind,
            });
        };

        if matches!(marker, '#' | '＃') {
            // A numeric HTML entity remains authored text, not a channel name.
            if source[..position].ends_with('&') {
                continue;
            }

            let length = tail
                .bytes()
                .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'/'))
                .count();

            if length > 0 {
                emit(ReferenceKind::Channel, &tail[..length]);
            }

            continue;
        }

        if source[..position].ends_with(':') {
            continue;
        }

        if marker == '@' && urls::is_email(&text[..offset], tail) {
            continue;
        }

        mentions::emit_candidates(tail, emit);
    }
}
