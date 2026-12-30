use super::{Budget, ParseError, SourceView, ViewRange};
use crate::engine::syntax::{MarkerKind, SourceSyntax, SyntaxMarker};

impl SourceView {
    pub(in crate::engine) fn content_syntax(
        &self,
        range: std::ops::Range<usize>,
        budget: &mut Budget,
    ) -> Result<Option<SourceSyntax>, ParseError> {
        self.syntax(&[self.range(range)?], &[], budget)
    }

    pub(in crate::engine) fn delimited_syntax(
        &self,
        open: std::ops::Range<usize>,
        close: std::ops::Range<usize>,
        budget: &mut Budget,
    ) -> Result<Option<SourceSyntax>, ParseError> {
        self.syntax(
            &[self.range(open.end..close.start)?],
            &[
                (MarkerKind::Open, self.range(open)?),
                (MarkerKind::Close, self.range(close)?),
            ],
            budget,
        )
    }

    /// Map rule-owned content and markers only when parsing with syntax capture.
    /// Each visited origin segment is charged before output spans are coalesced.
    pub fn syntax(
        &self,
        content: &[ViewRange],
        markers: &[(MarkerKind, ViewRange)],
        budget: &mut Budget,
    ) -> Result<Option<SourceSyntax>, ParseError> {
        if !self.captures_syntax() {
            return Ok(None);
        }

        let mut facts = SourceSyntax::default();

        for range in content {
            facts
                .content
                .extend(self.map_fragments(range.clone(), Some(budget))?);
        }

        facts.markers = self.syntax_markers(markers, budget)?;
        Ok(Some(facts))
    }

    /// Capture detached markers for source recognized without an AST node.
    pub fn syntax_markers(
        &self,
        markers: &[(MarkerKind, ViewRange)],
        budget: &mut Budget,
    ) -> Result<Vec<SyntaxMarker>, ParseError> {
        let mut result = Vec::new();
        if !self.captures_syntax() {
            return Ok(result);
        }

        for (kind, range) in markers {
            let spans = self.map_fragments(range.clone(), Some(budget))?;

            if !spans.is_empty() {
                result.push(SyntaxMarker::Marker { kind: *kind, spans });
            }
        }

        Ok(result)
    }

    /// Prefixes retain their consumed column count even when a tab was only
    /// partly consumed and the original byte cannot be split.
    pub fn prefix_syntax(
        &self,
        content: &[ViewRange],
        prefixes: impl IntoIterator<Item = ViewRange>,
        budget: &mut Budget,
    ) -> Result<Option<SourceSyntax>, ParseError> {
        let mut syntax = self.syntax(content, &[], budget)?;

        if let Some(syntax) = &mut syntax {
            for prefix in prefixes {
                let spans = self.map_fragments(prefix.clone(), Some(budget))?;

                if !spans.is_empty() {
                    syntax.markers.push(SyntaxMarker::Prefix {
                        spans,
                        columns: prefix.end - prefix.start,
                        text: self.literal(prefix)?.into_owned(),
                    });
                }
            }
        }

        Ok(syntax)
    }
}
