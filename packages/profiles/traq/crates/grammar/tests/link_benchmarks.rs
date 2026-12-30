use std::{hint::black_box, time::Instant};
use traq_markdown_grammar::Preset;

#[test]
#[ignore = "manual link scanning benchmark in release mode"]
fn benchmark_links() {
    let cases = [
        (
            "inline",
            Preset::CommonMark,
            r#"[link](https://example.com/a(b) "title") "#.repeat(250),
        ),
        (
            "rejected",
            Preset::CommonMark,
            format!("[x](https://example.com/{} ", "ab".repeat(160)).repeat(100),
        ),
        (
            "references",
            Preset::CommonMark,
            format!("[A b]: /path \"title\"\n\n{}", "[x][a  B] ".repeat(300)),
        ),
        (
            "definitions",
            Preset::CommonMark,
            (0..200)
                .map(|i| format!("[label {i}]: /path/{i} 'title'\n"))
                .collect(),
        ),
        (
            "linkify",
            Preset::TraqV1,
            "https://Example.COM/path?foo=1 //EXAMPLE.com/a trap.jp user@example.com ".repeat(60),
        ),
        (
            "rejected prefixes",
            Preset::TraqV1,
            "xhttps://example.com +http://invalid.test //local ".repeat(100),
        ),
    ];

    for (name, preset, source) in cases {
        let parser = preset.parser();
        let parse = || black_box(parser.parse(black_box(&source)).unwrap());
        drop(parse());

        let mut samples = [std::time::Duration::ZERO; 9];

        for sample in &mut samples {
            let start = Instant::now();

            for _ in 0..30 {
                drop(parse());
            }

            *sample = start.elapsed() / 30;
        }

        samples.sort_unstable();
        eprintln!(
            "{name}: {} ns/document",
            samples[samples.len() / 2].as_nanos()
        );
    }
}
