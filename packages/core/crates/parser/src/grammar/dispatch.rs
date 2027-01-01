use super::inline::InlineRule;

/// Each input byte selects one of at most 256 distinct candidate lists.
pub(super) struct Dispatch {
    classes: [u8; 256],
    lists: Box<[Box<[usize]>]>,
}

impl Dispatch {
    pub fn compile(rules: &[InlineRule]) -> Self {
        let mut classes = [0; 256];
        let mut lists: Vec<Box<[usize]>> = Vec::new();
        let mut candidates = Vec::new();

        for byte in u8::MIN..=u8::MAX {
            candidates.clear();

            for (index, rule) in rules.iter().enumerate() {
                let markers = rule.markers();
                if markers.is_empty() || markers.contains(&byte) {
                    candidates.push(index);
                }
            }

            let class = lists
                .iter()
                .position(|list| list.as_ref() == candidates)
                .unwrap_or_else(|| {
                    lists.push(Box::from(candidates.as_slice()));
                    lists.len() - 1
                });

            classes[usize::from(byte)] = u8::try_from(class).expect("one class per byte at most");
        }

        Self {
            classes,
            lists: lists.into_boxed_slice(),
        }
    }

    pub fn candidates(&self, byte: u8) -> &[usize] {
        let class = self.classes[usize::from(byte)];
        &self.lists[usize::from(class)]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wildcard_rules_keep_their_position_and_duplicate_markers_match_once() {
        let rule = |markers| InlineRule::new(markers, |_, _| Ok(None));
        let dispatch = Dispatch::compile(&[rule(b"xxz"), rule(b""), rule(b"yz"), rule(b"")]);

        for byte in u8::MIN..=u8::MAX {
            let expected: &[usize] = match byte {
                b'x' => &[0, 1, 3],
                b'y' => &[1, 2, 3],
                b'z' => &[0, 1, 2, 3],
                _ => &[1, 3],
            };

            assert_eq!(dispatch.candidates(byte), expected);
        }

        assert_eq!(dispatch.lists.len(), 4);
    }

    #[test]
    fn every_byte_can_have_its_own_candidate_list() {
        static MARKERS: [[u8; 1]; 256] = {
            let mut markers = [[0]; 256];
            let mut i = 0;

            while i < 256 {
                markers[i] = [i as u8];
                i += 1;
            }

            markers
        };

        let rules: Vec<_> = MARKERS
            .iter()
            .map(|marker| InlineRule::new(marker, |_, _| Ok(None)))
            .collect();
        let dispatch = Dispatch::compile(&rules);

        for byte in u8::MIN..=u8::MAX {
            assert_eq!(dispatch.candidates(byte), [usize::from(byte)]);
        }
    }
}
