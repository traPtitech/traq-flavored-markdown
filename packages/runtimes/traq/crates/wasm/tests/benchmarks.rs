#![cfg(feature = "runtime")]

use markdown_ast::Document;
use std::{hint::black_box, time::Instant};
use traq_markdown_processing::{extraction::MessageExtractor, rendering::PlainTextRenderer};

fn measure<T>(name: &str, iterations: u32, mut operation: impl FnMut() -> T) {
    black_box(operation());
    let start = Instant::now();

    for _ in 0..iterations {
        black_box(operation());
    }

    eprintln!(
        "{name}: {:?}/iteration ({iterations} iterations)",
        start.elapsed() / iterations
    );
}

#[test]
#[ignore = "manual native pipeline benchmark; run in release mode"]
fn benchmark_pipeline_stages() {
    let parser = traq_markdown_grammar::Preset::TraqV1.parser();
    let extractor = MessageExtractor::new(Default::default()).unwrap();
    let renderer = PlainTextRenderer::new(Default::default()).unwrap();
    let process = |document: &Document| {
        (
            extractor.extract(document).unwrap(),
            renderer.render(document).unwrap(),
        )
    };

    let codec = traq_markdown_processing_service::nodes::codec();
    let source =
        "## 日😀\n\n> **bold** and [link](https://example.com) :stamp:\n\n- a\n- b\n\n".repeat(40);
    let document = parser.parse(&source).unwrap();
    let bytes = codec.encode(&document).unwrap();

    eprintln!(
        "{} source bytes, {} nodes",
        source.len(),
        document.node_count()
    );

    let parsed = parser.parse_with_syntax(&source).unwrap();

    measure("TFMR encode with syntax", 200, || {
        traq_markdown_processing_service::binary::REPLIES
            .encode_with_syntax(black_box(&parsed), false)
            .unwrap()
    });

    let binary = traq_markdown_processing_service::binary::encode(&document, true).unwrap();
    eprintln!("JSON {} bytes, TFMB {} bytes", bytes.len(), binary.len());

    measure("TFMB encode", 200, || {
        traq_markdown_processing_service::binary::encode(black_box(&document), true).unwrap()
    });

    measure("TFMB decode", 200, || {
        traq_markdown_processing_service::binary::decode(black_box(&binary)).unwrap()
    });

    measure("parse", 200, || parser.parse(black_box(&source)).unwrap());

    measure("parse with syntax", 200, || {
        parser.parse_with_syntax(black_box(&source)).unwrap()
    });

    measure("flat preorder spans", 2000, || {
        black_box(&document)
            .nodes()
            .map(|node| node.span().start)
            .sum::<usize>()
    });

    measure("JSON encode", 200, || {
        codec.encode(black_box(&document)).unwrap()
    });

    measure("JSON decode", 200, || {
        codec.decode(black_box(&bytes)).unwrap()
    });

    measure("extract", 500, || {
        extractor.extract(black_box(&document)).unwrap()
    });

    measure("render", 500, || {
        renderer.render(black_box(&document)).unwrap()
    });

    measure("process existing document", 200, || {
        process(black_box(&document))
    });

    measure("parse and process native document", 200, || {
        let parsed = parser.parse(black_box(&source)).unwrap();
        process(&parsed)
    });
}
