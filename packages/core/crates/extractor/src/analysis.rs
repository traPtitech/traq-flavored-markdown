use markdown_ast::Visit;

/// The location and original source of one node in document preorder.
#[derive(Clone, Copy)]
pub struct AnalysisContext<'a> {
    pub visit: Visit<'a>,
    pub source: &'a str,
}

impl<'a> AnalysisContext<'a> {
    /// Original spelling, including any Markdown delimiters.
    pub fn text(self) -> &'a str {
        let span = self.visit.node.span();
        &self.source[span.start..span.end]
    }
}

/// A scoped analysis. Its returned scope is inherited only by descendants;
/// siblings retain their parent's scope. Tuples compose independent analyses.
pub trait Collector<'a> {
    type Output;
    type Scope;
    type Error;

    fn initial(&self) -> Self::Scope;

    fn observe(
        &mut self,
        context: AnalysisContext<'a>,
        scope: &Self::Scope,
    ) -> Result<Self::Scope, Self::Error>;

    /// Finalize a successful traversal against the source that produced the visits.
    fn finish(self, source: &'a str) -> Result<Self::Output, Self::Error>;
}

impl<'a, A, B> Collector<'a> for (A, B)
where
    A: Collector<'a>,
    B: Collector<'a, Error = A::Error>,
{
    type Output = (A::Output, B::Output);
    type Scope = (A::Scope, B::Scope);
    type Error = A::Error;

    fn initial(&self) -> Self::Scope {
        (self.0.initial(), self.1.initial())
    }

    fn observe(
        &mut self,
        context: AnalysisContext<'a>,
        scope: &Self::Scope,
    ) -> Result<Self::Scope, Self::Error> {
        Ok((
            self.0.observe(context, &scope.0)?,
            self.1.observe(context, &scope.1)?,
        ))
    }

    fn finish(self, source: &'a str) -> Result<Self::Output, Self::Error> {
        Ok((self.0.finish(source)?, self.1.finish(source)?))
    }
}

/// Consume the per-document state and return only completed results.
pub fn collect<'a, C>(
    document: &'a markdown_ast::Document,
    mut collector: C,
) -> Result<C::Output, C::Error>
where
    C: Collector<'a>,
{
    let source = document.source();

    document.try_visit(collector.initial(), |visit, scope| {
        collector.observe(AnalysisContext { visit, source }, scope)
    })?;

    collector.finish(source)
}
