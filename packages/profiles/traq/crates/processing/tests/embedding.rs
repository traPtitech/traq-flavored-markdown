use markdown_traq_contracts::ReferenceKind;
use serde::Deserialize;
use std::collections::HashMap;
use traq_markdown_grammar::Preset;
use traq_markdown_processing::embedding;

#[test]
fn embedding_matches_shared_traq_v1_fixtures() {
    #[derive(Deserialize)]
    struct Fixtures {
        identities: Identities,
        cases: Vec<Case>,
    }

    #[derive(Deserialize)]
    struct Identities {
        user: HashMap<String, String>,
        group: HashMap<String, String>,
        channel: HashMap<String, String>,
    }

    #[derive(Deserialize)]
    struct Case {
        source: String,
        expected: String,
    }

    let Fixtures { identities, cases } = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/traq/embedding.json"
    ))
    .unwrap();

    let parser = Preset::TraqV1.parser();

    assert!(!cases.is_empty());

    for Case { source, expected } in cases {
        let plan = embedding::plan(&parser.parse(&source).unwrap()).unwrap();
        let actual = plan
            .apply(|kind, name| {
                let names = match kind {
                    ReferenceKind::User => &identities.user,
                    ReferenceKind::Group => &identities.group,
                    ReferenceKind::Channel => &identities.channel,
                };

                names.get(name).cloned()
            })
            .unwrap();

        assert_eq!(actual, expected, "{source}");
        assert_eq!(
            embedding::unembed(&parser.parse(&actual).unwrap()).unwrap(),
            source
        );
    }
}

#[test]
fn embedding_preserves_spoiler_scope_and_reference_identity() {
    use traq_markdown_processing::{extraction::MessageExtractor, rendering::PlainTextRenderer};

    let parser = Preset::TraqV1.parser();
    let renderer = PlainTextRenderer::new(Default::default()).unwrap();
    let extractor = MessageExtractor::new(Default::default()).unwrap();
    let id = "00000000-0000-0000-0000-000000000001";

    for source in [
        "!!注意!@alice 非公開!!",
        "!!@alice!!",
        "!!注意!#ch 非公開!!",
    ] {
        let original = parser.parse_inline(source).unwrap();
        let embedded = embedding::plan(&original)
            .unwrap()
            .apply(|_, _| Some(id.into()))
            .unwrap();
        let document = parser.parse_inline(&embedded).unwrap();

        assert_eq!(
            renderer.render(&document).unwrap(),
            renderer.render(&original).unwrap(),
            "{source}"
        );

        let references = extractor.extract(&document).unwrap().references;
        assert_eq!(references.embeddings.len(), 1);
        assert_eq!(references.embeddings[0].id, id);
        assert_eq!(embedding::unembed(&document).unwrap(), source);
    }

    let invalid = parser.parse_inline("!!{not a reference}!!").unwrap();
    assert!(renderer.render(&invalid).unwrap().chars().all(|c| c == '█'));
}

#[test]
fn escaped_delimiters_and_braces_keep_reference_json_literal() {
    use traq_markdown_processing::{extraction::MessageExtractor, rendering::PlainTextRenderer};

    let parser = Preset::TraqV1.parser();
    let renderer = PlainTextRenderer::new(Default::default()).unwrap();
    let extractor = MessageExtractor::new(Default::default()).unwrap();
    let json = r#"{"type":"user","raw":"@alice","id":"00000000-0000-0000-0000-000000000001"}"#;

    for (source, expected) in [
        (r"!!あああ!!{...}!!".to_owned(), "███{...}!!".to_owned()),
        (format!(r"!!あああ!!\{json}!!"), format!("███{json}!!")),
        (
            format!(r"!!あああ\!\!{json}!!"),
            "█".repeat(5 + json.chars().count()),
        ),
    ] {
        let document = parser.parse_inline(&source).unwrap();
        let references = extractor.extract(&document).unwrap().references;

        assert!(references.embeddings.is_empty(), "{source}");
        assert_eq!(renderer.render(&document).unwrap(), expected, "{source}");
    }
}

#[test]
fn mention_lookups_prioritize_longest_names_and_preserve_the_source_spelling() {
    use ReferenceKind::{Group, User};

    let parser = Preset::TraqV1.parser();
    let source = "😀 ＠A。 @開発部 @Aさん！";
    let document = parser.parse_inline(source).unwrap();
    let candidates = embedding::candidates(&document).unwrap();

    let attempts: Vec<_> = candidates
        .iter()
        .map(|candidate| {
            let span = candidate.span;
            assert_eq!(&source[span.start..span.end], candidate.raw);
            (
                candidate.kind,
                candidate.name.as_str(),
                candidate.raw.as_str(),
            )
        })
        .collect();

    assert_eq!(
        attempts,
        [
            (Group, "a。", "＠A。"),
            (User, "a", "＠A"),
            (Group, "a", "＠A"),
            (Group, "開発部", "@開発部"),
            (Group, "開発", "@開発"),
            (Group, "開", "@開"),
            (Group, "aさん！", "@Aさん！"),
            (Group, "aさん", "@Aさん"),
            (Group, "aさ", "@Aさ"),
            (User, "a", "@A"),
            (Group, "a", "@A"),
        ]
    );
}

#[test]
fn email_addresses_are_protected_even_without_linkify() {
    let parser = Preset::CommonMark.parser();
    let source = "info@a.jp <mail@a.jp> user+tag@team.dev (@team.dev)";
    let document = parser.parse_inline(source).unwrap();
    let candidates = embedding::candidates(&document).unwrap();

    assert!(
        candidates
            .iter()
            .all(|candidate| candidate.span.start == source.rfind('@').unwrap())
    );

    assert_eq!(candidates[0].raw, "@team.dev)");
    assert_eq!(candidates[1].raw, "@team.dev");
}

#[test]
fn email_protection_spans_formatting_but_requires_local_part_text() {
    for profile in [Preset::CommonMark, Preset::TraqV1] {
        let parser = profile.parser();

        for source in [
            "foo+_test_@a.jp",
            "foo+*test*@team.dev",
            "連絡先：foo#a+_test_@team.dev。",
            "foo#a@team.dev",
            "連絡先：foo#a@team.**dev**。",
            "foo@**team**.dev",
            "foo@team._dev_",
            "foo@team.**example.com**",
            "foo@team.**example.com** ",
            "foo@team.**example.com**!",
        ] {
            let document = parser.parse_inline(source).unwrap();
            assert!(
                embedding::candidates(&document).unwrap().is_empty(),
                "{source}"
            );
        }

        for source in [
            "foo@team. **dev**",
            "foo@team.`dev`",
            "foo@team.**dev",
            "foo@team..**dev**",
        ] {
            let document = parser.parse_inline(source).unwrap();
            let candidates = embedding::candidates(&document).unwrap();

            assert!(
                candidates.iter().any(|candidate| candidate.raw == "@team"),
                "{source}"
            );
        }

        for source in ["**@team.dev**", "`code`@team.dev", "[link](/x)@team.dev"] {
            let document = parser.parse_inline(source).unwrap();
            let candidates = embedding::candidates(&document).unwrap();

            assert_eq!(candidates[0].raw, "@team.dev", "{source}");
        }
    }
}

#[test]
fn invalid_resolver_ids_abort_before_trying_shorter_names() {
    let parser = Preset::TraqV1.parser();
    let plan = embedding::plan(&parser.parse_inline("@alice。").unwrap()).unwrap();

    let error = plan
        .apply(|_, name| {
            assert_eq!(name, "alice。");
            Some("not-a-uuid".into())
        })
        .unwrap_err();

    assert_eq!(error.code(), "invalid_reference_id");
}

#[test]
fn the_plan_owns_its_source_and_retries_unresolved_candidates_in_order() {
    let parser = Preset::TraqV1.parser();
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
    let parser = Preset::TraqV1.parser();

    for protected in [
        "[source](https://example.org)",
        "[source](/x)",
        "[@inside](https://example.org/@path)",
        "![@alt](https://example.org/img.png)",
        "[![@alt](https://example.org/@img)](https://example.org/@path)",
        "`https://example.org/@code`",
        "example.org/@path`code`",
        "<https://example.org/@path>",
        "(https://example.org/)",
        "(https://example.org/(path))",
    ] {
        for separator in ["", "、", " "] {
            let source = format!("{protected}{separator}@alice");
            let document = parser.parse(&source).unwrap();
            let candidates = embedding::candidates(&document).unwrap();

            assert_eq!(
                candidates
                    .iter()
                    .take(2)
                    .map(|c| c.kind)
                    .collect::<Vec<_>>(),
                [ReferenceKind::User, ReferenceKind::Group],
                "{source}"
            );

            for candidate in candidates {
                assert!("@alice".starts_with(&candidate.raw), "{source}");
                assert_eq!(candidate.span.start, source.len() - "@alice".len());
                assert_eq!(
                    candidate.span.end,
                    candidate.span.start + candidate.raw.len()
                );
            }
        }
    }
}

#[test]
fn bare_urls_are_not_reference_embedding_candidates_even_across_formatting() {
    let parser = Preset::TraqV1.parser();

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

    assert_eq!(candidates.len(), 11);

    assert!(
        candidates
            .iter()
            .all(|candidate| candidate.span.start >= 22)
    );
}

#[test]
fn email_links_do_not_become_reference_embedding_candidates() {
    let source = "info@trap.jp contact@midorimu.si @alice";

    let document = Preset::TraqV1.parser().parse_inline(source).unwrap();

    let candidates = embedding::candidates(&document).unwrap();

    assert_eq!(candidates.len(), 10);

    assert!(
        candidates
            .iter()
            .all(|candidate| candidate.span.start == source.rfind('@').unwrap())
    );

    assert_eq!(embedding::unembed(&document).unwrap(), source);
}
