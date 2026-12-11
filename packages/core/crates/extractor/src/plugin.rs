use crate::{AnalysisContext, Error, Result};
use markdown_ast::NodeData;
use markdown_definitions::PluginDeclaration as Declaration;
use markdown_definitions::handlers::Handlers;
use std::sync::Arc;

pub(crate) type Handler<R> = Arc<dyn Fn(AnalysisContext<'_>, &mut R) -> Result<()> + Send + Sync>;

pub struct ExtractionPlugin<R> {
    handlers: Handlers<Handler<R>>,
}

impl<R> Clone for ExtractionPlugin<R> {
    fn clone(&self) -> Self {
        Self {
            handlers: self.handlers.clone(),
        }
    }
}

impl<R> ExtractionPlugin<R> {
    pub(super) fn handlers(&self) -> &Handlers<Handler<R>> {
        &self.handlers
    }

    pub fn new(declaration: &Declaration) -> Self {
        Self {
            handlers: Handlers::new(declaration),
        }
    }

    pub fn on<T: NodeData>(
        &mut self,
        handler: impl Fn(&T, AnalysisContext<'_>, &mut R) -> Result<()> + Send + Sync + 'static,
    ) -> Result<()> {
        self.handlers
            .on::<T>(Self::handler(handler))
            .map_err(Into::into)
    }

    pub fn replace<T: NodeData>(
        &mut self,
        handler: impl Fn(&T, AnalysisContext<'_>, &mut R) -> Result<()> + Send + Sync + 'static,
    ) -> Result<()> {
        self.handlers
            .replace::<T>(Self::handler(handler))
            .map_err(Into::into)
    }

    fn handler<T: NodeData>(
        handler: impl Fn(&T, AnalysisContext<'_>, &mut R) -> Result<()> + Send + Sync + 'static,
    ) -> Handler<R> {
        Arc::new(move |context, result| {
            handler(
                context
                    .visit
                    .node
                    .payload::<T>()
                    .ok_or(Error::InvalidPayload {
                        expected: std::any::type_name::<T>(),
                    })?,
                context,
                result,
            )
        })
    }
}
