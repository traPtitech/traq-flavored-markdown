use super::Budget;
use crate::{ParseError, Span};
use std::{any::Any, ops::Range, sync::Arc};

mod capture;
mod context;
mod cursor;
mod mapping;
mod tabs;
pub use cursor::{Cursor, SourceOffset, ViewOffset, ViewRange};
use mapping::SourceMap;

#[cfg(test)]
mod tests;

#[derive(Clone)]
pub struct SourceView {
    options: SourceOptions,
    backing: Arc<MappedSource>,
    range: Range<usize>,
}

#[derive(Clone, Default)]
struct SourceOptions {
    captures_syntax: bool,
    context: Option<Arc<Vec<Arc<dyn Any + Send + Sync>>>>,
}

struct MappedSource {
    text: String,
    // SourceView UTF-8 byte boundary -> original UTF-8 byte boundary.
    // Only character boundaries are used; replacement-character interiors are
    // mapped to the original start and never sliced by the parser.
    offsets: Vec<usize>,
    // Exact selected source, including the ends lost at joined boundaries.
    origins: SourceMap,
    // Whole tab expansions in the block view. A partially consumed tab is
    // deliberately absent: its remaining columns are literal spaces.
    tabs: Vec<Range<usize>>,
}

impl SourceView {
    /// Whether this parse requested optional source facts.
    pub fn captures_syntax(&self) -> bool {
        self.options.captures_syntax
    }

    pub(super) fn capture_syntax(&mut self) {
        self.options.captures_syntax = true;
    }

    pub fn offset(&self, position: usize) -> Result<ViewOffset, ParseError> {
        if self.text().is_char_boundary(position) {
            Ok(ViewOffset::new(position))
        } else {
            Err(ParseError::InternalError)
        }
    }

    /// Convert checked scanner byte indexes into view coordinates.
    pub fn range(&self, range: Range<usize>) -> Result<ViewRange, ParseError> {
        let range = ViewOffset::new(range.start)..ViewOffset::new(range.end);
        self.check_range(&range)?;

        Ok(range)
    }

    fn check_range(&self, range: &ViewRange) -> Result<(), ParseError> {
        if range.start > range.end {
            return Err(ParseError::InternalError);
        }

        self.offset(range.start.get())?;
        self.offset(range.end.get())?;

        Ok(())
    }

    pub fn source_offset(&self, position: ViewOffset) -> Result<SourceOffset, ParseError> {
        self.offset(position.get())?;
        Ok(SourceOffset::new(self.offsets()[position.get()]))
    }

    pub fn cursor<'a, 'b>(
        &'a self,
        position: ViewOffset,
        budget: &'b mut crate::engine::Budget,
    ) -> Result<Cursor<'a, 'b>, ParseError> {
        Cursor::new(self.text(), position, budget)
    }

    pub(super) fn line_ranges(&self) -> impl Iterator<Item = ViewRange> + '_ {
        let mut position = 0;

        self.text().split_inclusive('\n').map(move |line| {
            let start = position;
            position += line.len();
            ViewOffset::new(start)..ViewOffset::new(position)
        })
    }

    pub fn text(&self) -> &str {
        &self.backing.text[self.range.clone()]
    }

    fn offsets(&self) -> &[usize] {
        &self.backing.offsets[self.range.start..=self.range.end]
    }

    fn mapped(
        options: SourceOptions,
        text: String,
        offsets: Vec<usize>,
        tabs: Vec<Range<usize>>,
        origins: SourceMap,
    ) -> Self {
        let range = 0..text.len();

        Self {
            options,
            backing: Arc::new(MappedSource {
                text,
                offsets,
                tabs,
                origins,
            }),
            range,
        }
    }

    /// Map both boundaries to the original source, including any skipped prefixes between them.
    pub fn source_span(&self, range: ViewRange) -> Result<Span, ParseError> {
        self.check_range(&range)?;

        Ok(self.span(range.start.get(), range.end.get()))
    }

    /// Original UTF-8 byte spans contributing to a view range, excluding skipped prefixes.
    ///
    /// Spans follow view order. Successive, forward source spans that touch or
    /// overlap are coalesced. An empty range returns no spans. A normalized
    /// character maps to its entire original spelling (for example CRLF or
    /// NUL); any part of an expanded tab maps to the whole original tab.
    pub fn source_fragments(&self, range: ViewRange) -> Result<Vec<Span>, ParseError> {
        self.map_fragments(range, None)
    }

    // Joined ranges may skip or reorder source fragments. Their endpoints alone
    // cannot establish that the entire projection belongs to a parent block.
    pub(super) fn origin_bounds(
        &self,
        range: Range<usize>,
        budget: &mut Budget,
    ) -> Result<Option<Span>, ParseError> {
        self.backing.origins.bounds(
            self.range.start + range.start..self.range.start + range.end,
            budget,
        )
    }

    fn map_fragments(
        &self,
        range: ViewRange,
        budget: Option<&mut Budget>,
    ) -> Result<Vec<Span>, ParseError> {
        self.check_range(&range)?;

        self.backing.origins.spans(
            self.range.start + range.start.get()..self.range.start + range.end.get(),
            budget,
        )
    }

    fn copy_origins(&self, range: Range<usize>, at: usize, origins: &mut SourceMap) {
        origins.append_from(
            &self.backing.origins,
            self.range.start + range.start..self.range.start + range.end,
            at,
        );
    }

    fn character_origin(&self, range: Range<usize>) -> Span {
        self.backing
            .origins
            .character_span(self.range.start + range.start..self.range.start + range.end)
            .unwrap_or_else(|| Span {
                start: self.offsets()[range.start],
                end: self.offsets()[range.end],
            })
    }

    pub fn join(&self, ranges: &[ViewRange]) -> Result<Self, ParseError> {
        for range in ranges {
            self.check_range(range)?;
        }

        Ok(self.select(ranges))
    }

    pub fn work_len(&self) -> usize {
        // Account for extension state and syntax capture as part of view work.
        self.text().len()
            + self.tabs_in(&(0..self.text().len())).count() * 2
            + self.backing.origins.segment_count(self.range.clone())
            + self
                .options
                .context
                .as_ref()
                .map_or(0, |context| context.len())
            + usize::from(self.captures_syntax())
    }

    fn select(&self, ranges: &[ViewRange]) -> Self {
        if let [first, ..] = ranges
            && let Some(last) = ranges.last()
            && ranges.windows(2).all(|pair| pair[0].end == pair[1].start)
        {
            return Self {
                options: self.options.clone(),
                backing: self.backing.clone(),
                range: self.range.start + first.start.get()..self.range.start + last.end.get(),
            };
        }

        let mut text = String::new();
        let mut offsets = vec![self.offsets()[0]];
        let mut tabs = vec![];
        let mut origins = SourceMap::default();

        for range in ranges {
            let range = &(range.start.get()..range.end.get());
            let start = text.len();

            tabs.extend(
                self.tabs_in(range)
                    .map(|tab| start + tab.start - range.start..start + tab.end - range.start),
            );

            offsets.pop();
            offsets.extend_from_slice(&self.offsets()[range.start..=range.end]);
            self.copy_origins(range.clone(), start, &mut origins);
            text.push_str(&self.text()[range.clone()]);
        }

        Self::mapped(self.options.clone(), text, offsets, tabs, origins)
    }

    fn tabs_in(&self, range: &Range<usize>) -> impl Iterator<Item = Range<usize>> + '_ {
        let start = self.range.start + range.start;
        let end = self.range.start + range.end;

        self.backing.tabs[self.backing.tabs.partition_point(|tab| tab.start < start)..]
            .iter()
            .take_while(move |tab| tab.end <= end)
            .map(|tab| tab.start - self.range.start..tab.end - self.range.start)
    }

    pub(super) fn new(source: &str) -> Self {
        let mut text = String::with_capacity(source.len());
        let mut offsets = vec![0];
        let mut origins = SourceMap::default();
        let mut chars = source.char_indices().peekable();

        while let Some((start, ch)) = chars.next() {
            let view_start = text.len();

            match ch {
                '\r' => {
                    let end = if chars.peek().is_some_and(|(_, ch)| *ch == '\n') {
                        chars.next();
                        start + 2
                    } else {
                        start + 1
                    };

                    text.push('\n');
                    offsets.push(end);
                    origins.append(view_start..text.len(), Span { start, end });
                }

                '\0' => {
                    text.push('\u{fffd}');
                    offsets.extend([start, start, start + 1]);

                    origins.append(
                        view_start..text.len(),
                        Span {
                            start,
                            end: start + 1,
                        },
                    );
                }

                _ => {
                    text.push(ch);
                    offsets.extend(start + 1..=start + ch.len_utf8());

                    origins.append(
                        view_start..text.len(),
                        Span {
                            start,
                            end: start + ch.len_utf8(),
                        },
                    );
                }
            }
        }

        Self::mapped(SourceOptions::default(), text, offsets, vec![], origins)
    }

    pub(super) fn span(&self, start: usize, end: usize) -> Span {
        debug_assert!(
            start <= end
                && self.text().is_char_boundary(start)
                && self.text().is_char_boundary(end)
        );

        Span {
            start: self.offsets()[start],
            end: self.offsets()[end],
        }
    }
}

impl std::ops::Index<ViewRange> for SourceView {
    type Output = str;

    fn index(&self, range: ViewRange) -> &Self::Output {
        &self.text()[range.start.get()..range.end.get()]
    }
}
