use super::SourceView;
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};

#[derive(Debug, PartialEq)]
struct ParentState(&'static str);

#[derive(Debug, PartialEq)]
struct OtherExtension(u32);

#[test]
fn document_source_reuses_only_unique_unchanged_backing() {
    let original = "a\tb\nc";
    let view = SourceView::new(original);
    let allocation = view.text().as_ptr();
    let source = view.into_document_source(original);

    assert_eq!(source, original);
    assert_eq!(source.as_ptr(), allocation);

    let shared = SourceView::new(original);
    let source = shared.clone().into_document_source(original);
    assert_eq!(source, original);
    assert_ne!(source.as_ptr(), shared.text().as_ptr());

    for original in ["\r", "a\r\nb", "x\0y", "\r\n\r\n\0"] {
        let view = SourceView::new(original);
        assert_ne!(view.text(), original);
        assert_eq!(view.into_document_source(original), original);
    }
}

#[test]
fn literal_checks_ranges_against_its_own_view() {
    let source = SourceView::new("日\t本");
    let ascii = SourceView::new("0123456789");

    for (start, end) in [(0, 1), (0, 9), (3, 2)] {
        let range = start..end;
        let range = super::ViewOffset::new(range.start)..super::ViewOffset::new(range.end);
        assert!(source.literal(range).is_err());
    }

    assert!(source.literal(ascii.range(0..1).unwrap()).is_err());
    assert_eq!(source.literal(source.range(0..3).unwrap()).unwrap(), "日");

    let expanded = source.expand_tabs();
    assert_eq!(
        expanded
            .literal(expanded.range(0..expanded.text().len()).unwrap())
            .unwrap(),
        "日\t本"
    );
}

#[test]
fn context_is_inherited_across_views_without_changing_parent_or_siblings() {
    let mut source = SourceView::new("a\tb\r\n");
    source.set_context(ParentState("outer"));
    source.set_context(OtherExtension(42));

    let mut child = source
        .join(&[source.range(0..4).unwrap()])
        .unwrap()
        .expand_tabs()
        .restore_tabs();

    let sibling = source.join(&[source.range(2..4).unwrap()]).unwrap();
    child.set_context(ParentState("inner"));

    let nested = child
        .join(&[child.range(0..1).unwrap(), child.range(2..4).unwrap()])
        .unwrap();

    assert_eq!(source.context::<ParentState>(), Some(&ParentState("outer")));

    assert_eq!(
        sibling.context::<ParentState>(),
        Some(&ParentState("outer"))
    );

    assert_eq!(nested.context::<ParentState>(), Some(&ParentState("inner")));

    assert_eq!(
        nested.context::<OtherExtension>(),
        Some(&OtherExtension(42))
    );

    assert_eq!(child.options.context.as_ref().unwrap().len(), 2);
    assert_eq!(nested.text(), "ab\n");

    assert_eq!(
        nested.source_span(nested.range(1..3).unwrap()).unwrap(),
        crate::Span { start: 2, end: 5 }
    );

    assert!(
        SourceView::new("next parse")
            .context::<ParentState>()
            .is_none()
    );
}

#[test]
fn context_lives_until_the_last_view_and_can_be_read_on_another_thread() {
    struct State(Arc<AtomicUsize>);

    impl Drop for State {
        fn drop(&mut self) {
            self.0.fetch_add(1, Ordering::SeqCst);
        }
    }

    let drops = Arc::new(AtomicUsize::new(0));
    let mut parent = SourceView::new("body");
    parent.set_context(State(drops.clone()));

    let child = parent.join(&[parent.range(0..4).unwrap()]).unwrap();
    drop(parent);

    assert_eq!(drops.load(Ordering::SeqCst), 0);

    std::thread::spawn(move || {
        assert!(child.context::<State>().is_some());
        drop(child);
    })
    .join()
    .unwrap();

    assert_eq!(drops.load(Ordering::SeqCst), 1);
}

#[test]
fn contiguous_views_share_mapping_and_partial_tabs_remain_literal_spaces() {
    let source = SourceView::new("α\r\n\t\0z");

    assert_eq!(source.text(), "α\n\t�z");
    let expanded = source.expand_tabs();

    let whole = expanded
        .join(&[
            expanded.range(3..7).unwrap(),
            expanded.range(7..11).unwrap(),
        ])
        .unwrap();

    let partial = expanded.join(&[expanded.range(4..11).unwrap()]).unwrap();

    assert!(Arc::ptr_eq(&expanded.backing, &whole.backing));
    assert!(Arc::ptr_eq(&expanded.backing, &partial.backing));
    assert_eq!(whole.restore_tabs().text(), "\t�z");
    assert_eq!(partial.restore_tabs().text(), "   �z");

    assert_eq!(
        source
            .source_offset(source.offset(3).unwrap())
            .unwrap()
            .get(),
        4
    );

    assert!(source.offset(1).is_err());
    assert!(source.offset(5).is_err());
    assert!(source.range(0..1).is_err());
    assert!(source.range(std::ops::Range { start: 4, end: 3 }).is_err());
    assert!(source.range(0..usize::MAX).is_err());
    let nul = source.range(4..7).unwrap();

    assert_eq!(&source[nul.clone()], "�");

    assert_eq!(
        source.source_span(nul).unwrap(),
        crate::Span { start: 5, end: 6 }
    );

    let start = source.offset(0).unwrap();

    for invalid in [start..start + 1, start + 2..start, start..start + 100] {
        assert!(source.source_span(invalid.clone()).is_err());
        assert!(source.source_fragments(invalid.clone()).is_err());
        assert!(source.join(&[invalid]).is_err());
    }

    let disjoint = expanded
        .join(&[
            expanded.range(0..3).unwrap(),
            expanded.range(7..11).unwrap(),
        ])
        .unwrap();

    assert!(!Arc::ptr_eq(&expanded.backing, &disjoint.backing));
    assert_eq!(disjoint.text(), "α\n�z");

    assert_eq!(
        disjoint.source_span(disjoint.range(3..7).unwrap()).unwrap(),
        crate::Span { start: 5, end: 7 }
    );
}

#[test]
fn cursor_rejects_invalid_boundaries_and_charges_utf8_bytes_without_moving_on_error() {
    use crate::engine::{Budget, ParseError, ParseLimits};
    let source = SourceView::new("αx!");

    let mut budget = Budget::new(ParseLimits {
        work: 3,
        ..ParseLimits::default()
    });

    let mut cursor = source
        .cursor(source.offset(0).unwrap(), &mut budget)
        .unwrap();

    let start = cursor.position();

    assert_eq!(cursor.consumed_since(start).unwrap(), "");
    assert_eq!(
        cursor.consumed_since(start + 2),
        Err(ParseError::InternalError)
    );
    assert_eq!(cursor.advance(1), Err(ParseError::InternalError));
    assert_eq!(cursor.position().get(), 0);
    assert_eq!(cursor.next_char().unwrap(), Some('α'));
    assert_eq!(cursor.next_char().unwrap(), Some('x'));

    assert!(
        matches!(cursor.next_char(), Err(ParseError::ResourceLimit { resource, .. }) if resource.as_str() == "work")
    );

    assert_eq!(cursor.position().get(), 3);
    assert_eq!(cursor.consumed_since(start).unwrap(), "αx");
    assert_eq!(
        cursor.consumed_since(start + 1),
        Err(ParseError::InternalError)
    );
}

#[test]
#[ignore = "manual source mapping benchmark, run in release mode with --nocapture"]
fn benchmark_source_views() {
    use std::{hint::black_box, time::Instant};

    fn median_ns<T>(iterations: u32, mut task: impl FnMut() -> T) -> u128 {
        let mut samples = [0; 9];

        for sample in &mut samples {
            let start = Instant::now();

            for _ in 0..iterations {
                black_box(task());
            }

            *sample = start.elapsed().as_nanos() / u128::from(iterations);
        }

        samples.sort_unstable();
        samples[samples.len() / 2]
    }

    fn measure(label: &str, build: impl Fn() -> SourceView) -> SourceView {
        let view = build();
        let backing = &view.backing;
        let capacity = backing.text.capacity()
            + backing.tabs.capacity() * size_of::<std::ops::Range<usize>>()
            + backing.origins.storage_bytes()
            + backing.boundaries.storage_bytes();
        let construction = median_ns(32, build);

        let positions: Vec<_> = view
            .text()
            .char_indices()
            .step_by(13)
            .map(|(index, _)| view.offset(index).unwrap())
            .collect();
        let lookups = median_ns(64, || {
            for &position in &positions {
                black_box(view.source_offset(black_box(position)).unwrap());
            }
        });

        println!(
            "{label} bytes={} capacity={capacity} build_ns={construction} lookups={} lookup_batch_ns={lookups}",
            view.text().len(),
            positions.len()
        );

        view
    }

    let plain = "a".repeat(65_536);
    let source = measure("plain", || SourceView::new(&plain));
    let lines = "> 日本語\ttext\r\n".repeat(3_600);
    let normalized = measure("normalized", || SourceView::new(&lines));
    let expanded = measure("expanded", || normalized.expand_tabs());
    let ranges: Vec<_> = expanded
        .line_ranges()
        .map(|line| line.start + 2..line.end)
        .collect();
    let selected = measure("joined", || expanded.join(&ranges).unwrap());
    measure("restored", || selected.restore_tabs());

    let shared = median_ns(500, || {
        for start in (0..65_536).step_by(512) {
            black_box(
                source
                    .join(&[source.range(start..start + 512).unwrap()])
                    .unwrap(),
            );
        }
    });

    println!("128 shared views ns={shared}");
}

fn source_fragments(view: &SourceView, range: std::ops::Range<usize>) -> Vec<crate::Span> {
    view.source_fragments(view.range(range).unwrap()).unwrap()
}

#[test]
fn exact_origins_exclude_removed_quote_prefixes_without_changing_ast_envelopes() {
    for newline in ["\n", "\r\n", "\r"] {
        let original = format!("> **a{newline}> b**");
        let source = SourceView::new(&original);

        let joined = source
            .join(&[source.range(2..6).unwrap(), source.range(8..11).unwrap()])
            .unwrap();

        assert_eq!(joined.text(), "**a\nb**");

        assert_eq!(
            joined.source_span(joined.range(3..4).unwrap()).unwrap(),
            crate::Span {
                start: 5,
                end: 7 + newline.len()
            }
        );

        assert_eq!(
            source_fragments(&joined, 3..4),
            [crate::Span {
                start: 5,
                end: 5 + newline.len()
            }]
        );

        let spans = source_fragments(&joined, 2..5);

        let slices: Vec<_> = spans
            .iter()
            .map(|span| &original[span.start..span.end])
            .collect();

        assert_eq!(slices, [format!("a{newline}"), "b".into()]);

        let nested = joined
            .join(&[joined.range(0..1).unwrap(), joined.range(2..5).unwrap()])
            .unwrap();

        assert_eq!(nested.text(), "*a\nb");
        let spans = source_fragments(&nested, 0..4);

        let slices: Vec<_> = spans
            .iter()
            .map(|span| &original[span.start..span.end])
            .collect();

        assert_eq!(slices, ["*".into(), format!("a{newline}"), "b".into()]);
    }
}

#[test]
fn exact_origins_survive_removed_table_escapes_and_shared_subviews() {
    let source = SourceView::new("| a\\|b |");

    let cell = source
        .join(&[source.range(2..3).unwrap(), source.range(4..6).unwrap()])
        .unwrap();

    assert_eq!(cell.text(), "a|b");

    assert_eq!(
        source_fragments(&cell, 0..3),
        [
            crate::Span { start: 2, end: 3 },
            crate::Span { start: 4, end: 6 }
        ]
    );

    let slice = cell.join(&[cell.range(0..2).unwrap()]).unwrap();

    assert!(Arc::ptr_eq(&cell.backing, &slice.backing));

    assert_eq!(
        source_fragments(&slice, 0..2),
        [
            crate::Span { start: 2, end: 3 },
            crate::Span { start: 4, end: 5 }
        ]
    );

    assert_eq!(
        source_fragments(&slice.expand_tabs().restore_tabs(), 1..2),
        [crate::Span { start: 4, end: 5 }]
    );
}

#[test]
fn normalized_characters_map_to_their_whole_original_spelling() {
    let original = "\u{feff}α\r\n\0😀";
    let source = SourceView::new(original);

    assert_eq!(source.text(), "\u{feff}α\n�😀");

    for (range, expected) in [
        (0..3, "\u{feff}"),
        (3..5, "α"),
        (5..6, "\r\n"),
        (6..9, "\0"),
        (9..13, "😀"),
    ] {
        let spans = source_fragments(&source, range);

        assert_eq!(spans.len(), 1);
        assert_eq!(&original[spans[0].start..spans[0].end], expected);
    }

    assert_eq!(
        source_fragments(&source, 0..13),
        [crate::Span {
            start: 0,
            end: original.len()
        }]
    );

    for offset in [0, 3, 5, 6, 9, 13] {
        assert!(source_fragments(&source, offset..offset).is_empty());
    }

    for range in [
        1..3,
        6..7,
        10..13,
        0..14,
        std::ops::Range { start: 9, end: 5 },
    ] {
        assert!(
            source
                .source_fragments(
                    super::ViewOffset::new(range.start)..super::ViewOffset::new(range.end)
                )
                .is_err()
        );
    }
}

#[test]
fn partially_selected_tabs_retain_their_origin_through_further_transformations() {
    let source = SourceView::new("a\tb");
    let expanded = source.expand_tabs();

    assert_eq!(expanded.text(), "a   b");

    for position in 1..4 {
        assert_eq!(
            source_fragments(&expanded, position..position + 1),
            [crate::Span { start: 1, end: 2 }]
        );
    }

    let partial = expanded
        .join(&[expanded.range(2..5).unwrap()])
        .unwrap()
        .restore_tabs();

    assert_eq!(partial.text(), "  b");

    assert_eq!(
        source_fragments(&partial, 0..1),
        [crate::Span { start: 1, end: 2 }]
    );

    assert_eq!(
        source_fragments(&partial.expand_tabs(), 0..3),
        [crate::Span { start: 1, end: 3 }]
    );

    let whole = expanded
        .join(&[expanded.range(1..5).unwrap()])
        .unwrap()
        .restore_tabs();

    assert_eq!(whole.text(), "\tb");
    let expanded_again = whole.expand_tabs();

    assert_eq!(expanded_again.text(), "    b");

    for position in 0..4 {
        assert_eq!(
            source_fragments(&expanded_again, position..position + 1),
            [crate::Span { start: 1, end: 2 }]
        );
    }

    assert_eq!(
        source_fragments(&expanded_again.restore_tabs(), 0..2),
        [crate::Span { start: 1, end: 3 }]
    );
}

#[test]
fn expanding_an_already_expanded_view_retains_whole_tabs() {
    let source = SourceView::new("a\tb\t");
    let expanded = source.expand_tabs();
    let repeated = expanded.expand_tabs();

    assert!(Arc::ptr_eq(&expanded.backing, &repeated.backing));
    assert_eq!(repeated.restore_tabs().text(), source.text());
}

#[test]
fn unicode_normalization_and_multiple_tabs_keep_origins_across_nested_views() {
    let source = SourceView::new("😀\tα\r\n>\t\0z");
    let expanded = source.expand_tabs();

    assert_eq!(expanded.text(), "😀   α\n>   �z");

    let selected = expanded
        .join(&[
            expanded.range(0..10).unwrap(),
            expanded.range(12..18).unwrap(),
        ])
        .unwrap()
        .restore_tabs();

    assert_eq!(selected.text(), "😀\tα\n  �z");

    let expected = [
        ("😀", 0..4),
        ("\t", 4..5),
        ("α", 5..7),
        ("\r\n", 7..9),
        ("\t", 10..11),
        ("\t", 10..11),
        ("\0", 11..12),
        ("z", 12..13),
    ];

    let original = "😀\tα\r\n>\t\0z";

    for ((position, ch), (spelling, range)) in selected.text().char_indices().zip(expected) {
        let spans = source_fragments(&selected, position..position + ch.len_utf8());

        assert_eq!(
            spans,
            [crate::Span {
                start: range.start,
                end: range.end
            }]
        );

        assert_eq!(&original[range], spelling);
    }

    let reexpanded = selected.expand_tabs();

    assert_eq!(reexpanded.text(), "😀   α\n  �z");

    for view in [&selected, &reexpanded, &reexpanded.restore_tabs()] {
        assert_eq!(
            source_fragments(view, 0..view.text().len()),
            [
                crate::Span { start: 0, end: 9 },
                crate::Span { start: 10, end: 13 }
            ]
        );
    }
}

#[test]
fn source_fragments_preserve_view_order_and_empty_selections_have_no_origin() {
    let source = SourceView::new("abcde");

    let reordered = source
        .join(&[source.range(3..5).unwrap(), source.range(0..2).unwrap()])
        .unwrap();

    assert_eq!(reordered.text(), "deab");

    assert_eq!(
        source_fragments(&reordered, 0..4),
        [
            crate::Span { start: 3, end: 5 },
            crate::Span { start: 0, end: 2 }
        ]
    );

    for empty in [
        source.join(&[]).unwrap(),
        source.join(&[source.range(2..2).unwrap()]).unwrap(),
    ] {
        assert_eq!(empty.text(), "");
        assert!(source_fragments(&empty.expand_tabs().restore_tabs(), 0..0).is_empty());
    }

    assert_eq!(source.backing.origins.segment_count(0..5), 1);
}

fn boundaries(view: &SourceView) -> Vec<usize> {
    (0..=view.text().len())
        .filter_map(|pos| view.offset(pos).ok())
        .map(|pos| view.source_offset(pos).unwrap().get())
        .collect()
}

#[test]
fn view_boundaries_survive_clipped_tabs_and_empty_join_tails() {
    let source = SourceView::new("a\tb\r\nc\0d").expand_tabs();

    assert_eq!(boundaries(&source), [0, 1, 1, 1, 2, 3, 5, 6, 7, 8]);

    let clipped = source
        .join(&[source.range(6..7).unwrap(), source.range(1..3).unwrap()])
        .unwrap();

    assert_eq!(clipped.text(), "c  ");
    assert_eq!(boundaries(&clipped), [5, 1, 1, 1]);
    assert_eq!(
        source_fragments(&clipped, 1..3),
        [crate::Span { start: 1, end: 2 }]
    );

    let selected = source
        .join(&[
            source.range(1..4).unwrap(),
            source.range(7..10).unwrap(),
            source.range(0..0).unwrap(),
        ])
        .unwrap();

    assert_eq!(boundaries(&selected), [1, 1, 1, 6, 0]);
    assert_eq!(boundaries(&selected.restore_tabs()), [1, 6, 0]);
    assert_eq!(
        boundaries(&selected.restore_tabs().expand_tabs()),
        [1, 1, 1, 1, 6, 0]
    );
    assert_eq!(boundaries(&clipped.join(&[]).unwrap()), [5]);
}

#[test]
fn joining_overlapping_and_reordered_ranges_keeps_each_selected_boundary() {
    let source = SourceView::new("a\tb\r\nc\0d").expand_tabs();
    let offsets = boundaries(&source);
    let positions: Vec<_> = source
        .text()
        .char_indices()
        .map(|(pos, _)| pos)
        .chain(std::iter::once(source.text().len()))
        .collect();
    let ranges: Vec<_> = (0..positions.len())
        .flat_map(|start| (start..positions.len()).map(move |end| start..end))
        .collect();

    for first in &ranges {
        for second in &ranges {
            let selections = [first, second].map(|range| {
                source
                    .range(positions[range.start]..positions[range.end])
                    .unwrap()
            });

            let joined = source.join(&selections).unwrap();
            let mut expected = offsets[first.clone()].to_vec();
            expected.extend_from_slice(&offsets[second.start..=second.end]);

            assert_eq!(boundaries(&joined), expected, "{first:?} + {second:?}");
        }
    }
}

#[test]
fn boundary_width_depends_on_original_offsets_even_after_reordering() {
    for last in [65_535, 65_536] {
        let source = SourceView::new(&format!("{}x", "a".repeat(last)));
        let reordered = source
            .join(&[
                source.range(last..last + 1).unwrap(),
                source.range(0..1).unwrap(),
            ])
            .unwrap();

        assert_eq!(boundaries(&reordered), [last, 0, 1]);
        assert_eq!(
            boundaries(
                &source
                    .join(&[source.range(last..last + 1).unwrap()])
                    .unwrap()
            ),
            [last, last + 1]
        );
    }
}

#[test]
fn syntax_mapping_charges_every_visited_origin_before_coalescing() {
    use crate::{ParseError, ParseLimits, ParseResource, engine::Budget, syntax::MarkerKind};

    let mut source = SourceView::new("\0\0x");
    source.capture_syntax();
    let range = source.range(0..source.text().len()).unwrap();

    assert_eq!(
        source.backing.origins.segment_count(0..source.text().len()),
        3
    );

    for mode in ["content", "marker", "prefix"] {
        let mut budget = Budget::new(ParseLimits {
            work: 6,
            ..ParseLimits::default()
        });

        let mut capture = || match mode {
            "content" => source.syntax(std::slice::from_ref(&range), &[], &mut budget),
            "marker" => source.syntax(&[], &[(MarkerKind::Open, range.clone())], &mut budget),
            "prefix" => source.prefix_syntax(&[], [range.clone()], &mut budget),
            _ => unreachable!(),
        };

        for _ in 0..2 {
            let facts = capture().unwrap().unwrap();

            let spans = if mode == "content" {
                &facts.content
            } else {
                facts.markers[0].spans()
            };

            assert_eq!(spans, &[crate::Span { start: 0, end: 3 }]);
        }

        assert!(matches!(
            capture(),
            Err(ParseError::ResourceLimit {
                resource: ParseResource::Work,
                limit: 6,
                actual: Some(actual),
                ..
            }) if actual > 6
        ));
    }
}

#[test]
fn syntax_mapping_spends_no_work_when_capture_is_disabled() {
    use crate::{ParseLimits, engine::Budget, syntax::MarkerKind};

    let source = SourceView::new("\0\0x");
    let range = source.range(0..source.text().len()).unwrap();

    let mut budget = Budget::new(ParseLimits {
        work: 0,
        ..ParseLimits::default()
    });

    assert_eq!(
        source
            .syntax(
                std::slice::from_ref(&range),
                &[(MarkerKind::Open, range.clone())],
                &mut budget
            )
            .unwrap(),
        None
    );

    assert_eq!(
        source.prefix_syntax(&[], [range], &mut budget).unwrap(),
        None
    );
}
