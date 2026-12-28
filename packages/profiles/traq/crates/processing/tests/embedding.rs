mod support;

use markdown_traq_contracts::ReferenceKind;
use traq_markdown_features::GrammarProfile;
use traq_markdown_processing::embedding;

#[test]
fn the_plan_owns_its_source_and_retries_unresolved_candidates_in_order() {
    let parser = support::parser(GrammarProfile::TraqV1);
    let source = "😀 @Alice #general";
    let plan = embedding::plan(&parser.parse_inline(source).unwrap()).unwrap();
    let mut attempts = Vec::new();

    assert_eq!(plan.apply(|_, _| None).unwrap(), source);

    let embedded = plan
        .apply(|kind, name| {
            attempts.push((kind, name.to_owned()));

            match kind {
                ReferenceKind::User => Some(String::new()),
                ReferenceKind::Group => Some("00000000-0000-0000-0000-000000000001".into()),
                ReferenceKind::Channel => None,
            }
        })
        .unwrap();

    assert_eq!(
        attempts,
        [
            (ReferenceKind::User, "alice".into()),
            (ReferenceKind::Group, "alice".into()),
            (ReferenceKind::Channel, "general".into()),
        ]
    );

    assert_eq!(
        embedded,
        r#"😀 !{"type":"group","raw":"@Alice","id":"00000000-0000-0000-0000-000000000001"} #general"#
    );

    assert_eq!(
        embedding::unembed(&parser.parse_inline(&embedded).unwrap()).unwrap(),
        source
    );

    assert_eq!(plan.apply(|_, _| None).unwrap(), source);
}

#[test]
fn reference_candidates_resume_after_markdown_boundaries() {
    let parser = support::parser(GrammarProfile::TraqV1);

    for protected in [
        "[source](https://example.org)",
        "[source](/x)",
        "[@inside](https://example.org/@path)",
        "![@alt](https://example.org/img.png)",
        "[![@alt](https://example.org/@img)](https://example.org/@path)",
        "`https://example.org/@code`",
        "example.org/@path`code`",
        "<https://example.org/@path>",
    ] {
        for separator in ["", "、", " "] {
            let source = format!("{protected}{separator}@alice");
            let document = parser.parse(&source).unwrap();
            let candidates = embedding::candidates(&document).unwrap();

            assert_eq!(
                candidates.iter().map(|c| c.kind).collect::<Vec<_>>(),
                [ReferenceKind::User, ReferenceKind::Group],
                "{source}"
            );

            for candidate in candidates {
                assert_eq!(candidate.raw, "@alice", "{source}");
                assert_eq!(candidate.span.start, source.len() - "@alice".len());
                assert_eq!(candidate.span.end, source.len());
            }
        }
    }
}

#[test]
fn bare_urls_are_not_reference_embedding_candidates_even_across_formatting() {
    let parser = support::parser(GrammarProfile::TraqV1);

    for source in [
        "https://example.com#a",
        "example.com/#a",
        "example.com/hello#a",
        "https://example.com/@alice",
        "example.com/users/@alice/hello",
        "//example.com/@alice",
        "**https://example.com/**@alice**",
        ">https://example.com/@alice",
        "==example.com/@alice==",
        "接続先https://example.com/@alice",
        "[source](/x)example.org/**path**/@alice",
        "`code`example.org/#a",
    ] {
        let document = parser.parse_inline(source).unwrap();

        assert!(
            embedding::candidates(&document).unwrap().is_empty(),
            "{source}"
        );
    }

    let source = "https://example.com/#a @alice #a";
    let document = parser.parse_inline(source).unwrap();
    let candidates = embedding::candidates(&document).unwrap();

    assert_eq!(candidates.len(), 3);

    assert!(
        candidates
            .iter()
            .all(|candidate| candidate.span.start >= 22)
    );
}

#[test]
fn email_links_do_not_become_reference_embedding_candidates() {
    let source = "info@trap.jp contact@midorimu.si @alice";

    let document = support::parser(GrammarProfile::TraqV1)
        .parse_inline(source)
        .unwrap();

    let candidates = embedding::candidates(&document).unwrap();

    assert_eq!(candidates.len(), 2);

    assert!(candidates.iter().all(|candidate| candidate.raw == "@alice"));

    assert_eq!(embedding::unembed(&document).unwrap(), source);
}
