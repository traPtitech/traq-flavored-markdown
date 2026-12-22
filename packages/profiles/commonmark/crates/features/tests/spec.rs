#[path = "../../../../../../tests/support/commonmark_html.rs"]
mod html;

use markdown_commonmark_features::parser;
use serde_json::Value;

#[test]
fn commonmark_0_31_2_specification() {
    let parser = parser();

    let cases: Vec<Value> = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/commonmark-0.31.2.json"
    ))
    .unwrap();

    assert_eq!(cases.len(), 652);

    for case in cases {
        let document = parser.parse(case["markdown"].as_str().unwrap()).unwrap();

        assert_eq!(
            html::render(document.children()),
            case["html"].as_str().unwrap(),
            "CommonMark example {} ({})",
            case["example"],
            case["section"]
        );
    }
}
