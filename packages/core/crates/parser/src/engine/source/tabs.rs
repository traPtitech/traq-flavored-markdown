use super::{ParseError, SourceMap, SourceView, ViewRange};
use std::borrow::Cow;

impl SourceView {
    #[must_use]
    pub fn expand_tabs(&self) -> Self {
        let mut text = String::with_capacity(self.text().len());
        let mut offsets = vec![self.offsets()[0]];
        let mut tabs = vec![];
        let mut origins = SourceMap::default();
        let mut column = 0;
        let mut copied_from = 0;
        let mut copied_to = 0;

        for (pos, ch) in self.text().char_indices() {
            if ch == '\t' {
                self.copy_origins(copied_from..pos, copied_to, &mut origins);
                let width = 4 - column % 4;

                origins.append(
                    text.len()..text.len() + width,
                    self.character_origin(pos..pos + 1),
                );

                tabs.push(text.len()..text.len() + width);
                text.extend(std::iter::repeat_n(' ', width));

                offsets.extend(std::iter::repeat_n(self.offsets()[pos], width - 1));
                offsets.push(self.offsets()[pos + 1]);
                column += width;
                copied_from = pos + 1;
                copied_to = text.len();
            } else {
                text.push(ch);
                offsets.extend_from_slice(&self.offsets()[pos + 1..=pos + ch.len_utf8()]);
                column = if ch == '\n' { 0 } else { column + 1 };
            }
        }

        self.copy_origins(copied_from..self.text().len(), copied_to, &mut origins);

        Self::mapped(self.options.clone(), text, offsets, tabs, origins)
    }

    pub fn literal(&self, range: ViewRange) -> Result<Cow<'_, str>, ParseError> {
        self.range(range.start.get()..range.end.get())?;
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
        if self.tabs_in(&(0..self.text().len())).next().is_none() {
            return self.clone();
        }

        let mut text = String::new();
        let mut offsets = vec![self.offsets()[0]];
        let mut origins = SourceMap::default();
        let mut pos = 0;

        for tab in self.tabs_in(&(0..self.text().len())) {
            self.copy_origins(pos..tab.start, text.len(), &mut origins);
            text.push_str(&self.text()[pos..tab.start]);
            offsets.extend_from_slice(&self.offsets()[pos + 1..=tab.start]);

            origins.append(
                text.len()..text.len() + 1,
                self.character_origin(tab.clone()),
            );

            text.push('\t');
            offsets.push(self.offsets()[tab.end]);
            pos = tab.end;
        }

        self.copy_origins(pos..self.text().len(), text.len(), &mut origins);
        text.push_str(&self.text()[pos..]);
        offsets.extend_from_slice(&self.offsets()[pos + 1..]);

        Self::mapped(self.options.clone(), text, offsets, vec![], origins)
    }
}
