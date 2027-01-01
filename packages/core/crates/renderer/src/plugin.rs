use crate::{Context, Error, Output, Result};
use markdown_ast::{Children, Node, NodeData};
use markdown_definitions::PluginDeclaration as Declaration;
use markdown_definitions::handlers::Handlers;
use std::sync::Arc;

type Render = dyn Fn(Node<'_>, &Context<'_>, &mut Output<'_>) -> Result<()> + Send + Sync;
type Wrapper = dyn Fn(Node<'_>, &mut Output<'_>, Next<'_>) -> Result<()> + Send + Sync;

/// Render the same node through the remaining wrappers and the selected implementation.
pub type Next<'a> = &'a dyn Fn(&mut Output<'_>) -> Result<()>;

#[derive(Clone)]
pub(crate) struct Handler {
    render: Option<Arc<Render>>,
    wrappers: Vec<Arc<Wrapper>>,
}

impl Handler {
    pub(crate) fn is_transparent(&self) -> bool {
        self.render.is_none() && self.wrappers.is_empty()
    }

    pub(crate) fn run(
        &self,
        node: Node<'_>,
        context: &Context<'_>,
        output: &mut Output<'_>,
    ) -> Result<()> {
        self.invoke(&self.wrappers, node, context, output)
    }

    fn invoke(
        &self,
        wrappers: &[Arc<Wrapper>],
        node: Node<'_>,
        context: &Context<'_>,
        output: &mut Output<'_>,
    ) -> Result<()> {
        let Some((outer, rest)) = wrappers.split_last() else {
            return match &self.render {
                Some(render) => render(node, context, output),
                None => context.children(node.children(), output),
            };
        };

        outer(node, output, &|output| {
            self.invoke(rest, node, context, output)
        })
    }
}

/// An implementation snapshot referring to a shared declaration.
#[derive(Clone)]
pub struct RenderPlugin {
    handlers: Handlers<Handler>,
}

impl RenderPlugin {
    pub(super) fn handlers(&self) -> &Handlers<Handler> {
        &self.handlers
    }

    pub fn new(declaration: &Declaration) -> Self {
        Self {
            handlers: Handlers::new(declaration),
        }
    }

    /// Register one handler per payload type. Captured configuration is shared
    /// by every preset and renderer holding this implementation snapshot.
    pub fn on<T: NodeData>(
        &mut self,
        handler: impl Fn(&T, Children<'_>, &Context<'_>, &mut Output<'_>) -> Result<()>
        + Send
        + Sync
        + 'static,
    ) -> Result<()> {
        self.handlers.on::<T>(Handler {
            render: Some(erase(handler)),
            wrappers: Vec::new(),
        })?;

        Ok(())
    }

    /// Render a structural wrapper through the normal child dispatch path.
    pub fn transparent<T: NodeData>(&mut self) -> Result<()> {
        self.handlers.on::<T>(Handler {
            render: None,
            wrappers: Vec::new(),
        })?;

        Ok(())
    }

    /// Replace the implementation in this snapshot, preserving its wrappers.
    pub fn replace<T: NodeData>(
        &mut self,
        handler: impl Fn(&T, Children<'_>, &Context<'_>, &mut Output<'_>) -> Result<()>
        + Send
        + Sync
        + 'static,
    ) -> Result<()> {
        self.handlers
            .update::<T>(|entry| entry.render = Some(erase(handler)))?;
        Ok(())
    }

    /// Later wrappers surround earlier ones. Call next(output) to delegate.
    pub fn wrap<T: NodeData>(
        &mut self,
        wrapper: impl Fn(&T, &mut Output<'_>, Next<'_>) -> Result<()> + Send + Sync + 'static,
    ) -> Result<()> {
        self.handlers.update::<T>(|entry| {
            entry.wrappers.push(Arc::new(move |node, output, next| {
                wrapper(payload(node)?, output, next)
            }));
        })?;

        Ok(())
    }
}

fn payload<T: NodeData>(node: Node<'_>) -> Result<&T> {
    node.payload::<T>().ok_or(Error::InvalidPayload {
        expected: std::any::type_name::<T>(),
    })
}

fn erase<T: NodeData>(
    handler: impl Fn(&T, Children<'_>, &Context<'_>, &mut Output<'_>) -> Result<()>
    + Send
    + Sync
    + 'static,
) -> Arc<Render> {
    Arc::new(move |node, context, output| handler(payload(node)?, node.children(), context, output))
}
