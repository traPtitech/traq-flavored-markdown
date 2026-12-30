use super::{ParseError, SourceView, ViewRange};
use std::{borrow::Cow, ops::Range};

enum TabReplacement {
    Spaces(usize),
    Tab,
}

impl SourceView {
    #[must_use]
    pub fn expand_tabs(&self) -> Self {
        let mut column = 0;

        let changes = self.text().char_indices().filter_map(|(position, ch)| {
            if ch == '\t' {
                let width = 4 - column % 4;
                column += width;
                return Some((position..position + 1, TabReplacement::Spaces(width)));
            }

            column = if ch == '\n' { 0 } else { column + 1 };
            None
        });

        self.replace_tabs(changes)
    }

    pub fn literal(&self, range: ViewRange) -> Result<Cow<'_, str>, ParseError> {
        self.check_range(&range)?;
        let range = range.start.get()..range.end.get();
        let mut tabs = self.tabs_in(&range).peekable();

        if tabs.peek().is_none() {
            return Ok(Cow::Borrowed(&self.text()[range]));
        }

        let mut text = String::new();
        let mut pos = range.start;

        for tab in tabs {
            text.push_str(&self.text()[pos..tab.start]);
            text.push('\t');
            pos = tab.end;
        }

        text.push_str(&self.text()[pos..range.end]);
        Ok(Cow::Owned(text))
    }

    #[must_use]
    pub fn restore_tabs(&self) -> Self {
        let changes = self
            .tabs_in(&(0..self.text().len()))
            .map(|tab| (tab, TabReplacement::Tab));
        self.replace_tabs(changes)
    }

    fn replace_tabs(&self, changes: impl Iterator<Item = (Range<usize>, TabReplacement)>) -> Self {
        let mut changes = changes.peekable();

        if changes.peek().is_none() {
            return self.clone();
        }

        let mut text = String::with_capacity(self.text().len());
        let mut tabs = Vec::new();
        let mut projection = self.backing.origins.project(self.range.start);
        let mut copied = 0;

        for (range, replacement) in changes {
            projection.copy(copied..range.start, text.len());
            text.push_str(&self.text()[copied..range.start]);
            copied = range.end;

            let start = text.len();

            match replacement {
                TabReplacement::Spaces(width) => {
                    text.extend(std::iter::repeat_n(' ', width));
                    tabs.push(start..text.len());
                }
                TabReplacement::Tab => text.push('\t'),
            }

            projection.replace_tab(range, start..text.len());
        }

        projection.copy(copied..self.text().len(), text.len());
        text.push_str(&self.text()[copied..]);

        Self::mapped(
            self.options.clone(),
            text,
            self.boundary(self.text().len()),
            tabs,
            projection.finish(),
        )
    }
}
