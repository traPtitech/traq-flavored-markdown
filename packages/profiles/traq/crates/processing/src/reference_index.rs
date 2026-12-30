//! Borrow the visits needed by multiple reference projections of one document.
use crate::{
    Result,
    embedding::{EmbeddingSpans, ReferenceEmbeddingPlan, UnembedCollector},
    extraction::{MessageExtraction, MessageExtractor},
};
use markdown_ast::{Document, Visit};
use markdown_commonmark_contracts::Link;
use markdown_extractor::{AnalysisContext, Collector, collect};
use markdown_traq_contracts::{Embedding, Reference};

// Indexed visits omit ancestors, so only collectors without inherited state can replay them.
trait FlatScope {}

impl FlatScope for () {}
impl<A: FlatScope, B: FlatScope> FlatScope for (A, B) {}

/// Reuse only reference-bearing nodes across distinct origins and label restoration.
pub struct ReferenceIndex<'a> {
    source: &'a str,
    visits: Vec<Visit<'a>>,
}

impl<'a> ReferenceIndex<'a> {
    pub fn new(document: &'a Document) -> Result<Self> {
        collect(document, ReferenceVisits::default())
    }

    /// Collect candidate ranges in the same traversal, with their own inherited scope.
    pub fn with_embedding_plan(document: &'a Document) -> Result<(Self, ReferenceEmbeddingPlan)> {
        let collectors = (ReferenceVisits::default(), EmbeddingSpans::default());
        let (index, targets) = collect(document, collectors)?;

        Ok((
            index,
            ReferenceEmbeddingPlan::new(document.source(), targets),
        ))
    }

    pub fn extract(&self, extractor: &MessageExtractor) -> Result<MessageExtraction> {
        let (references, message) = self.run(extractor.collectors())?;
        Ok(MessageExtraction::new(references, message))
    }

    pub fn unembed(&self) -> Result<String> {
        self.run(UnembedCollector::default())
    }

    fn run<C>(&self, mut collector: C) -> Result<C::Output>
    where
        C: Collector<'a, Error = crate::Error>,
        C::Scope: FlatScope,
    {
        let scope = collector.initial();

        for &visit in &self.visits {
            collector.observe(
                AnalysisContext {
                    visit,
                    source: self.source,
                },
                &scope,
            )?;
        }

        collector.finish(self.source)
    }
}

#[derive(Default)]
struct ReferenceVisits<'a>(Vec<Visit<'a>>);

impl<'a> Collector<'a> for ReferenceVisits<'a> {
    type Output = ReferenceIndex<'a>;
    type Scope = ();
    type Error = crate::Error;

    fn initial(&self) {}

    fn observe(&mut self, context: AnalysisContext<'a>, _: &()) -> Result<()> {
        let node = context.visit.node;

        if node.payload::<Reference>().is_some()
            || node.payload::<Embedding>().is_some()
            || node.payload::<Link>().is_some()
        {
            self.0.push(context.visit);
        }

        Ok(())
    }

    fn finish(self, source: &'a str) -> Result<Self::Output> {
        Ok(ReferenceIndex {
            source,
            visits: self.0,
        })
    }
}
