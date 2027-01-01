use crate::{Error, RenderPreset, Result, plugin::Handler};
use markdown_ast::{Document, Node};
use std::cell::Cell;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct RenderLimits {
    pub output_bytes: usize,
    /// Includes writes into temporary captures as well as final output.
    pub work_bytes: usize,
}

impl Default for RenderLimits {
    fn default() -> Self {
        Self {
            output_bytes: 1_048_576,
            work_bytes: 8_388_608,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Renderer {
    preset: RenderPreset,
    limits: RenderLimits,
}

impl Renderer {
    pub fn new(preset: &RenderPreset) -> Self {
        Self {
            preset: preset.clone(),
            limits: RenderLimits::default(),
        }
    }

    #[must_use]
    pub fn with_limits(mut self, limits: RenderLimits) -> Self {
        self.limits = limits;
        self
    }

    fn handler(&self, node: Node<'_>) -> Result<&Handler> {
        self.preset
            .handler(node.payload_type_id())
            .ok_or_else(|| Error::UnsupportedNode {
                payload_type: node.payload_type_name(),
            })
    }

    /// Resolve the whole document before any handler can suppress descendants.
    pub fn render(&self, document: &Document) -> Result<String> {
        let mut handlers = Vec::with_capacity(document.node_count());

        for node in document.nodes() {
            handlers.push(self.handler(node)?);
        }

        let context = Context {
            renderer: self,
            document,
            handlers,
            work: Cell::new(0),
        };

        let mut output = context.output();
        context.children(document.children(), &mut output)?;
        Ok(output.text)
    }
}

pub struct Context<'a> {
    renderer: &'a Renderer,
    document: &'a Document,
    handlers: Vec<&'a Handler>,
    work: Cell<usize>,
}

impl Context<'_> {
    fn output(&self) -> Output<'_> {
        Output {
            text: String::new(),
            limits: self.renderer.limits,
            work: &self.work,
        }
    }

    fn handler(&self, node: Node<'_>) -> Result<&Handler> {
        if self.document.contains(node) {
            return Ok(self.handlers[node.id().index()]);
        }

        // Plugins can also supply nodes from another snapshot.
        self.renderer.handler(node)
    }

    pub fn node(&self, node: Node<'_>, output: &mut Output<'_>) -> Result<()> {
        let handler = self.handler(node)?;
        if !handler.is_transparent() {
            return handler.run(node, self, output);
        }

        let mut descendants = node.descendants();
        let mut next = descendants.next();

        while let Some(child) = next {
            let handler = self.handler(child)?;

            next = if handler.is_transparent() {
                descendants.next()
            } else {
                // The handler owns the entire subtree, including any suppressed children.
                handler.run(child, self, output)?;
                descendants.nth(child.descendants().len())
            };
        }

        Ok(())
    }

    pub fn children<'a>(
        &self,
        nodes: impl IntoIterator<Item = Node<'a>>,
        output: &mut Output<'_>,
    ) -> Result<()> {
        for node in nodes {
            self.node(node, output)?;
        }

        Ok(())
    }

    /// Use only when a handler transforms rendered children (for example spoiler
    /// masking or list trimming). The capture shares the total work budget.
    pub fn capture_children<'a>(
        &self,
        nodes: impl IntoIterator<Item = Node<'a>>,
    ) -> Result<String> {
        let mut output = self.output();
        self.children(nodes, &mut output)?;
        Ok(output.text)
    }
}

/// A bounded sink. Handlers cannot allocate an unbounded subtree result or bypass
/// accounting by gaining mutable access to its buffer.
pub struct Output<'a> {
    text: String,
    limits: RenderLimits,
    work: &'a Cell<usize>,
}

impl Output<'_> {
    pub fn push(&mut self, value: &str) -> Result<()> {
        if value.len() > self.limits.output_bytes.saturating_sub(self.text.len()) {
            return Err(Error::ResourceLimit {
                resource: "output_bytes",
                limit: self.limits.output_bytes,
                actual: self.text.len().checked_add(value.len()),
            });
        }

        let actual = self.work.get().checked_add(value.len());
        let work = actual
            .filter(|work| *work <= self.limits.work_bytes)
            .ok_or(Error::ResourceLimit {
                resource: "work_bytes",
                limit: self.limits.work_bytes,
                actual,
            })?;

        self.work.set(work);
        self.text.push_str(value);
        Ok(())
    }
}
