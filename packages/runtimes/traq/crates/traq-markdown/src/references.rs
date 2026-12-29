//! Outputs for resolving reference names and recovering their original labels.

use crate::ReferenceEmbeddingPlan;
use markdown_output::{Output, ast};
use traq_markdown_processing::embedding;

pub fn embedding_plan() -> impl Output<Value = ReferenceEmbeddingPlan> + Clone {
    ast().try_map(|document| embedding::plan(&document))
}

pub fn unembedded_source() -> impl Output<Value = String> + Clone {
    ast().try_map(|document| embedding::unembed(&document))
}

#[cfg(test)]
mod tests {
    use crate::{ReferenceKind, Runtime, references, v1};

    #[test]
    fn resolving_one_candidate_keeps_the_original_source_and_consumes_its_range() {
        let grammar = Runtime::new().compile(&v1()).unwrap();
        let planner = grammar.with_output(references::embedding_plan()).unwrap();
        let restore = grammar
            .with_output(references::unembedded_source())
            .unwrap();
        let source = "😀 @alice ";
        let plan = planner.parse_inline(source).unwrap();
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
        assert_eq!(restore.parse_inline(&embedded).unwrap(), source);
    }
}
