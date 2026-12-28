use markdown_output::{Output, ast};
pub use traq_markdown_processing::embedding::{
    ReferenceEmbeddingCandidate, ReferenceEmbeddingPlan, plan as plan_reference_embedding,
    unembed as unembed_references,
};

pub fn embedding_plan() -> impl Output<Value = ReferenceEmbeddingPlan> + Clone {
    ast().try_map(|document| plan_reference_embedding(&document))
}

pub fn unembedded_source() -> impl Output<Value = String> + Clone {
    ast().try_map(|document| unembed_references(&document))
}

#[cfg(test)]
mod tests {
    use super::*;
    use markdown_traq_contracts::ReferenceKind;

    #[test]
    fn resolving_one_candidate_keeps_the_original_source_and_consumes_its_range() {
        let parser = traq_markdown_grammar::presets::traq::v1::parser();
        let source = "😀 @alice ";
        let document = parser.parse_inline(source).unwrap();
        let plan = plan_reference_embedding(&document).unwrap();
        let mut attempts = Vec::new();

        assert_eq!(plan.apply(|_, _| None).unwrap(), source);

        let embedded = plan
            .apply(|kind, name| {
                assert_eq!(name, "alice");
                attempts.push(kind);
                Some("00000000-0000-0000-0000-000000000001".into())
            })
            .unwrap();

        assert_eq!(attempts, [ReferenceKind::User]);
        assert!(embedded.starts_with("😀 !{"));
        assert_eq!(
            unembed_references(&parser.parse_inline(&embedded).unwrap()).unwrap(),
            source
        );
    }
}
