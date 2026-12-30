use crate::{ParseError, Span, engine::Budget};
use std::ops::Range;

/// Source intervals in view order. At a join, the following interval owns the boundary.
/// Normalization and selection split linear runs. A replacement character or expanded tab is atomic.
#[derive(Default)]
pub(super) struct SourceMap {
    segments: Vec<Segment>,
}

/// Derived from the finished origin segments, excluding the final boundary.
pub(super) enum Boundaries {
    Linear(usize),
    Compact(Box<[u16]>),
    Wide(Box<[usize]>),
}

impl Boundaries {
    pub fn offset(&self, position: usize) -> usize {
        match self {
            Self::Linear(start) => start + position,
            Self::Compact(offsets) => usize::from(offsets[position]),
            Self::Wide(offsets) => offsets[position],
        }
    }

    #[cfg(test)]
    pub fn storage_bytes(&self) -> usize {
        match self {
            Self::Linear(_) => 0,
            Self::Compact(offsets) => std::mem::size_of_val(&**offsets),
            Self::Wide(offsets) => std::mem::size_of_val(&**offsets),
        }
    }
}

struct Segment {
    view: Range<usize>,
    source: Span,
    linear: bool,
}

impl Segment {
    fn origin(&self, range: Range<usize>) -> Span {
        if !self.linear {
            return self.source;
        }

        Span {
            start: self.source.start + (range.start - self.view.start),
            end: self.source.start + (range.end - self.view.start),
        }
    }
}

impl SourceMap {
    #[cfg(test)]
    pub fn storage_bytes(&self) -> usize {
        self.segments.capacity() * size_of::<Segment>()
    }

    pub fn boundaries(&self) -> Boundaries {
        let Some(last) = self.segments.last() else {
            return Boundaries::Linear(0);
        };

        if self.segments.len() == 1 && last.linear {
            return Boundaries::Linear(last.source.start);
        }

        // Interior offsets for a source up to 64 KiB fit in 16 bits.
        if self
            .segments
            .iter()
            .all(|segment| segment.source.end <= usize::from(u16::MAX) + 1)
        {
            Boundaries::Compact(self.build_index(last.view.end, |offset| offset as u16))
        } else {
            Boundaries::Wide(self.build_index(last.view.end, |offset| offset))
        }
    }

    fn build_index<T>(&self, len: usize, encode: impl Fn(usize) -> T) -> Box<[T]> {
        let mut index = Vec::with_capacity(len);

        for segment in &self.segments {
            if segment.linear {
                index.extend((segment.source.start..segment.source.end).map(&encode));
            } else {
                index.extend((0..segment.view.len()).map(|_| encode(segment.source.start)));
            }
        }

        debug_assert_eq!(index.len(), len);
        index.into_boxed_slice()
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

    pub fn project(&self, base: usize) -> Projection<'_> {
        Projection {
            source: self,
            base,
            next: 0,
            origins: Self::default(),
        }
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
        self.selected_from(self.first(range.start), range)
    }

    fn first(&self, start: usize) -> usize {
        self.segments
            .partition_point(|segment| segment.view.end <= start)
    }

    fn selected_from(
        &self,
        first: usize,
        range: Range<usize>,
    ) -> impl Iterator<Item = Segment> + '_ {
        self.segments[first..]
            .iter()
            .take_while(move |segment| segment.view.start < range.end)
            .filter_map(move |segment| {
                let start = segment.view.start.max(range.start);
                let end = segment.view.end.min(range.end);

                (start < end).then(|| Segment {
                    view: start..end,
                    source: segment.origin(start..end),
                    linear: segment.linear,
                })
            })
    }
}

/// Adjacent copies and tab replacements normally continue in the same or next segment.
/// Arbitrary joins can also skip or revisit segments.
pub(super) struct Projection<'a> {
    source: &'a SourceMap,
    base: usize,
    next: usize,
    origins: SourceMap,
}

impl Projection<'_> {
    fn seek(&mut self, position: usize) {
        if !self
            .source
            .segments
            .get(self.next)
            .is_some_and(|segment| segment.view.contains(&position))
        {
            self.next = self.source.first(position);
        }
    }

    pub fn copy(&mut self, range: Range<usize>, at: usize) {
        if range.is_empty() {
            return;
        }

        let start = self.base + range.start;
        self.seek(start);

        for mut segment in self
            .source
            .selected_from(self.next, start..self.base + range.end)
        {
            if segment.view.end == self.source.segments[self.next].view.end {
                self.next += 1;
            }

            segment.view = at + (segment.view.start - start)..at + (segment.view.end - start);
            self.origins.push(segment);
        }
    }

    pub fn replace_tab(&mut self, range: Range<usize>, replacement: Range<usize>) {
        let start = self.base + range.start;
        self.seek(start);
        let end = self.base + range.end;
        let segment = &self.source.segments[self.next];
        debug_assert!(end <= segment.view.end);

        if end == segment.view.end {
            self.next += 1;
        }

        self.origins.append(replacement, segment.origin(start..end));
    }

    pub fn finish(self) -> SourceMap {
        self.origins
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
