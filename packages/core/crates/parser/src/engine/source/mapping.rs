use crate::{ParseError, Span, engine::Budget};
use std::ops::Range;

/// Exact origins, independently of the boundary offsets used for AST envelopes.
/// Ordinary source is one linear segment; normalization and selection split it
/// only where necessary. A replacement character or expanded tab is atomic.
#[derive(Default)]
pub(super) struct SourceMap {
    segments: Vec<Segment>,
}

struct Segment {
    view: Range<usize>,
    source: Span,
    linear: bool,
}

impl SourceMap {
    #[cfg(test)]
    pub fn storage_bytes(&self) -> usize {
        self.segments.capacity() * size_of::<Segment>()
    }

    pub fn append(&mut self, view: Range<usize>, source: Span) {
        let linear = view.len() == source.end - source.start;

        self.push(Segment {
            view,
            source,
            linear,
        });
    }

    fn push(&mut self, segment: Segment) {
        if segment.view.is_empty() {
            return;
        }

        if let Some(previous) = self.segments.last_mut()
            && previous.view.end == segment.view.start
            && ((previous.linear && segment.linear && previous.source.end == segment.source.start)
                || (!previous.linear && !segment.linear && previous.source == segment.source))
        {
            previous.view.end = segment.view.end;
            previous.source.end = segment.source.end;
        } else {
            self.segments.push(segment);
        }
    }

    /// Copy a selected interval, retaining each transformation's atomic origin.
    pub fn append_from(&mut self, source: &Self, range: Range<usize>, at: usize) {
        for mut segment in source.selected(range.clone()) {
            segment.view =
                at + segment.view.start - range.start..at + segment.view.end - range.start;

            self.push(segment);
        }
    }

    /// Transformations of a tab always originate in one source character,
    /// including when that tab was previously expanded and restored.
    pub fn character_span(&self, range: Range<usize>) -> Option<Span> {
        let mut segments = self.selected(range);
        let span = segments.next().map(|segment| segment.source);
        debug_assert!(span.is_some() && segments.next().is_none());
        span
    }

    pub fn spans(
        &self,
        range: Range<usize>,
        mut budget: Option<&mut Budget>,
    ) -> Result<Vec<Span>, ParseError> {
        let mut spans: Vec<Span> = vec![];

        for segment in self.selected(range) {
            if let Some(budget) = &mut budget {
                budget.spend(1)?;
            }

            let span = segment.source;

            if let Some(previous) = spans.last_mut()
                && previous.start <= span.start
                && span.start <= previous.end
            {
                previous.end = previous.end.max(span.end);
            } else {
                spans.push(span);
            }
        }

        Ok(spans)
    }

    pub fn segment_count(&self, range: Range<usize>) -> usize {
        self.selected(range).count()
    }

    pub fn bounds(
        &self,
        range: Range<usize>,
        budget: &mut Budget,
    ) -> Result<Option<Span>, ParseError> {
        let mut spans = self.selected(range).map(|segment| segment.source);
        let Some(mut bounds) = spans.next() else {
            return Ok(None);
        };

        // The candidate covers the first span. Only fragmented views need extra work.
        for span in spans {
            budget.spend(1)?;
            bounds.start = bounds.start.min(span.start);
            bounds.end = bounds.end.max(span.end);
        }

        Ok(Some(bounds))
    }

    fn selected(&self, range: Range<usize>) -> impl Iterator<Item = Segment> + '_ {
        let first = self
            .segments
            .partition_point(|segment| segment.view.end <= range.start);

        self.segments[first..]
            .iter()
            .take_while(move |segment| segment.view.start < range.end)
            .filter_map(move |segment| {
                let start = segment.view.start.max(range.start);
                let end = segment.view.end.min(range.end);

                (start < end).then(|| Segment {
                    view: start..end,
                    source: if segment.linear {
                        Span {
                            start: segment.source.start + start - segment.view.start,
                            end: segment.source.start + end - segment.view.start,
                        }
                    } else {
                        segment.source
                    },
                    linear: segment.linear,
                })
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ParseLimits;

    #[test]
    fn bounds_charge_only_additional_fragments_in_the_selected_range() {
        let mut map = SourceMap::default();
        map.append(0..2, Span { start: 9, end: 11 });
        map.append(2..4, Span { start: 1, end: 3 });
        map.append(4..6, Span { start: 6, end: 8 });
        let mut budget = Budget::new(ParseLimits {
            work: 1,
            ..Default::default()
        });

        assert_eq!(map.bounds(1..1, &mut budget).unwrap(), None);
        assert_eq!(
            map.bounds(0..2, &mut budget).unwrap(),
            Some(Span { start: 9, end: 11 })
        );
        assert_eq!(
            map.bounds(1..4, &mut budget).unwrap(),
            Some(Span { start: 1, end: 11 })
        );
        assert_eq!(budget.remaining_work(), 0);
        assert!(map.bounds(0..6, &mut budget).is_err());
    }
}
