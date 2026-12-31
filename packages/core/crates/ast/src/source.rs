use crate::Span;
use std::borrow::Cow;

/// Original UTF-8 source addressed exclusively by byte offsets.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SourceText<'a>(&'a str);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceEdit<'a> {
    pub span: Span,
    pub text: Cow<'a, str>,
}

impl<'a> SourceEdit<'a> {
    pub fn new(span: Span, text: impl Into<Cow<'a, str>>) -> Self {
        Self {
            span,
            text: text.into(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum SourceError {
    InvalidSpan {
        span: Span,
    },
    InvalidEditSpan {
        index: usize,
        span: Span,
    },
    OverlappingEdits {
        index: usize,
        span: Span,
        previous_end: usize,
    },
    ResourceLimit {
        resource: &'static str,
        limit: usize,
        actual: Option<usize>,
    },
}

impl SourceError {
    pub fn span(&self) -> Option<Span> {
        match self {
            Self::InvalidSpan { span }
            | Self::InvalidEditSpan { span, .. }
            | Self::OverlappingEdits { span, .. } => Some(*span),
            Self::ResourceLimit { .. } => None,
        }
    }

    /// Zero-based position in the slice passed to the replacement operation.
    pub fn edit_index(&self) -> Option<usize> {
        match self {
            Self::InvalidEditSpan { index, .. } | Self::OverlappingEdits { index, .. } => {
                Some(*index)
            }
            Self::InvalidSpan { .. } | Self::ResourceLimit { .. } => None,
        }
    }
}

impl<'a> SourceText<'a> {
    pub fn new(source: &'a str) -> Self {
        Self(source)
    }

    pub fn as_str(self) -> &'a str {
        self.0
    }

    pub fn byte_len(self) -> usize {
        self.0.len()
    }

    pub fn is_boundary(self, offset: usize) -> bool {
        self.0.is_char_boundary(offset)
    }

    pub fn slice(self, span: Span) -> Result<&'a str, SourceError> {
        self.0
            .get(span.start..span.end)
            .ok_or(SourceError::InvalidSpan { span })
    }

    /// Apply ordered, disjoint replacements without changing untouched bytes.
    pub fn replace(self, edits: &[SourceEdit<'_>]) -> Result<String, SourceError> {
        self.replace_with_limit(edits, usize::MAX)
    }

    /// Preflight every range and output byte count before allocating the result.
    pub fn replace_with_limit(
        self,
        edits: &[SourceEdit<'_>],
        limit: usize,
    ) -> Result<String, SourceError> {
        let resource = |actual| SourceError::ResourceLimit {
            resource: "output_bytes",
            limit,
            actual,
        };

        let mut position = 0;
        let mut length = 0usize;

        for (index, edit) in edits.iter().enumerate() {
            let span = edit.span;
            if self.slice(span).is_err() {
                return Err(SourceError::InvalidEditSpan { index, span });
            }

            if span.start < position {
                return Err(SourceError::OverlappingEdits {
                    index,
                    span,
                    previous_end: position,
                });
            }

            let total = length
                .checked_add(span.start - position)
                .and_then(|length| length.checked_add(edit.text.len()));
            length = total
                .filter(|length| *length <= limit)
                .ok_or_else(|| resource(total))?;

            position = span.end;
        }

        let total = length.checked_add(self.byte_len() - position);
        length = total
            .filter(|length| *length <= limit)
            .ok_or_else(|| resource(total))?;

        let mut output = String::new();
        output
            .try_reserve_exact(length)
            .map_err(|_| resource(None))?;
        position = 0;

        for edit in edits {
            output.push_str(&self.0[position..edit.span.start]);
            output.push_str(&edit.text);
            position = edit.span.end;
        }

        output.push_str(&self.0[position..]);
        Ok(output)
    }
}

impl std::fmt::Display for SourceError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidSpan { span } => {
                write!(f, "invalid source span {}..{}", span.start, span.end)
            }

            Self::InvalidEditSpan { index, span } => write!(
                f,
                "source edit {index} has invalid span {}..{}",
                span.start, span.end
            ),

            Self::OverlappingEdits {
                index,
                span,
                previous_end,
            } => write!(
                f,
                "source edit {index} at {}..{} precedes previous end {previous_end}",
                span.start, span.end
            ),

            Self::ResourceLimit {
                resource, limit, ..
            } => write!(f, "{resource} limit: {limit}"),
        }
    }
}

impl std::error::Error for SourceError {}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Fixture {
        name: String,
        source: String,
        slices: Vec<Edit>,
        invalid_spans: Vec<Range>,
        edits: Vec<Edit>,
        expected: String,
    }

    #[derive(Deserialize)]
    struct Range {
        start: usize,
        end: usize,
    }

    impl Range {
        fn span(&self) -> Span {
            Span {
                start: self.start,
                end: self.end,
            }
        }
    }

    #[derive(Deserialize)]
    struct Edit {
        start: usize,
        end: usize,
        text: String,
    }

    impl Edit {
        fn span(&self) -> Span {
            Span {
                start: self.start,
                end: self.end,
            }
        }
    }

    #[test]
    fn shared_source_byte_fixtures() {
        let fixtures: Vec<Fixture> = serde_json::from_str(include_str!(
            "../../../../../tests/fixtures/source-spans.json"
        ))
        .unwrap();

        for fixture in fixtures {
            let source = SourceText::new(&fixture.source);

            assert_eq!(source.as_str(), fixture.source);
            assert_eq!(source.byte_len(), fixture.source.len());

            for slice in fixture.slices {
                assert_eq!(
                    source.slice(slice.span()).unwrap(),
                    slice.text,
                    "{}",
                    fixture.name
                );
            }

            for span in fixture.invalid_spans {
                let span = span.span();
                assert_eq!(source.slice(span), Err(SourceError::InvalidSpan { span }));

                let edits = [
                    SourceEdit::new(Span { start: 0, end: 0 }, "prefix"),
                    SourceEdit::new(span, ""),
                ];

                let error = source.replace(&edits).unwrap_err();
                assert_eq!(error.edit_index(), Some(1), "{}", fixture.name);
                assert_eq!(error.span(), Some(span), "{}", fixture.name);
            }

            let edits: Vec<_> = fixture
                .edits
                .iter()
                .map(|edit| SourceEdit::new(edit.span(), edit.text.as_str()))
                .collect();

            assert_eq!(
                source.replace(&edits).unwrap(),
                fixture.expected,
                "{}",
                fixture.name
            );

            assert_eq!(
                source
                    .replace_with_limit(&edits, fixture.expected.len())
                    .unwrap(),
                fixture.expected
            );

            assert!(
                source
                    .replace_with_limit(&edits, fixture.expected.len() - 1)
                    .is_err()
            );
        }
    }

    #[test]
    fn edits_are_validated_before_output_and_must_be_disjoint() {
        let source = SourceText::new("éab");

        assert!(!source.is_boundary(1));
        assert!(!source.is_boundary(5));
        assert!(source.is_boundary(4));

        let first = SourceEdit::new(Span { start: 0, end: 3 }, "x");
        let crossing = Span { start: 2, end: 4 };

        assert_eq!(
            source.replace(&[first.clone(), SourceEdit::new(crossing, "y")]),
            Err(SourceError::OverlappingEdits {
                index: 1,
                span: crossing,
                previous_end: 3
            })
        );

        let invalid = Span { start: 1, end: 2 };

        assert_eq!(
            source.replace(&[first, SourceEdit::new(invalid, "y")]),
            Err(SourceError::InvalidEditSpan {
                index: 1,
                span: invalid
            })
        );

        assert!(matches!(
            source.replace_with_limit(&[], 3),
            Err(SourceError::ResourceLimit {
                resource: "output_bytes",
                limit: 3,
                actual: Some(4)
            })
        ));

        // A removed suffix does not count toward the bounded output.
        assert_eq!(
            source
                .replace_with_limit(
                    &[
                        SourceEdit::new(Span { start: 0, end: 2 }, String::from("abc")),
                        SourceEdit::new(Span { start: 2, end: 4 }, "")
                    ],
                    3
                )
                .unwrap(),
            "abc"
        );
    }
}
