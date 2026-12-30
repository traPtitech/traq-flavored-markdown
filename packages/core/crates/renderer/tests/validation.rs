use markdown_ast::{DocumentBuilder, NodeData, NodeInput, NodeRole, Span};
use markdown_definitions::PluginDeclaration as Declaration;
use markdown_renderer::RenderPlugin;
use markdown_renderer::RenderPresetBuilder;
use markdown_renderer::Renderer;
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};

#[derive(Debug, Clone, PartialEq)]
struct Text(String);

impl NodeData for Text {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Inline) }
    }

    fn payload_bytes(&self) -> usize {
        self.0.len()
    }
}

#[derive(Debug, Clone, PartialEq)]
struct Hidden;

impl NodeData for Hidden {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Opaque) }
    }

    fn payload_bytes(&self) -> usize {
        0
    }
}

#[derive(Debug, Clone, PartialEq)]
struct Invalid;

impl NodeData for Invalid {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Opaque) }
    }

    fn payload_bytes(&self) -> usize {
        0
    }

    fn validate_payload(&self, _: &[NodeInput]) -> Result<(), markdown_ast::PayloadError> {
        let valid = false;

        if valid {
            Ok(())
        } else {
            Err(markdown_ast::PayloadError::new("custom payload invariant"))
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
struct Unknown;

impl NodeData for Unknown {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Opaque) }
    }

    fn payload_bytes(&self) -> usize {
        0
    }
}

fn leaf<T: NodeData>(value: T) -> NodeInput {
    NodeInput::leaf(Span { start: 0, end: 0 }, value)
}

fn renderer(calls: Arc<AtomicUsize>) -> Renderer {
    let mut plugin = RenderPlugin::new(&Declaration::new("validation"));

    plugin
        .on::<Text>(|v, _, _, output| output.push(&v.0))
        .unwrap();

    plugin
        .on::<Hidden>(move |_, _, _, output| {
            calls.fetch_add(1, Ordering::Relaxed);
            output.push("hidden")
        })
        .unwrap();

    plugin
        .on::<Invalid>(|_, _, _, output| output.push("invalid"))
        .unwrap();

    let mut builder = RenderPresetBuilder::new();
    builder.add(&plugin).unwrap();
    Renderer::new(&builder.build().unwrap())
}

#[test]
fn suppressed_descendants_are_checked_before_running_any_handler() {
    let calls = Arc::new(AtomicUsize::new(0));
    let renderer = renderer(calls.clone());

    for (child, expected) in [
        (leaf(Unknown), "unsupported_node"),
        (leaf(Invalid), "invalid_node"),
        (
            NodeInput::leaf(Span { start: 1, end: 2 }, Text("bad span".into())),
            "invalid_node",
        ),
    ] {
        let doc = DocumentBuilder::from_nodes(
            "é".into(),
            vec![NodeInput::new(
                Span { start: 0, end: 2 },
                Hidden,
                vec![child],
            )],
        );

        assert_eq!(
            doc.finish()
                .map_err(markdown_renderer::Error::from)
                .and_then(|doc| renderer.render(&doc))
                .map_err(|error| error.code()),
            Err(expected)
        );
    }

    assert_eq!(calls.load(Ordering::Relaxed), 0);
}

#[test]
fn resource_boundaries_and_per_render_budgets_are_preserved() {
    let renderer = renderer(Arc::new(AtomicUsize::new(0)));

    let build = |nodes| DocumentBuilder::from_nodes(String::new(), nodes);
    let doc = build(vec![leaf(Text("x".repeat(1_048_576)))])
        .finish()
        .unwrap();

    assert_eq!(
        renderer
            .render(&doc)
            .map_err(|error| error.code())
            .unwrap()
            .len(),
        1_048_576
    );

    assert_eq!(
        renderer
            .render(&doc)
            .map_err(|error| error.code())
            .unwrap()
            .len(),
        1_048_576
    );

    let doc = build(vec![leaf(Text("x".repeat(1_048_577)))]);

    assert_eq!(
        doc.finish()
            .map_err(markdown_renderer::Error::from)
            .and_then(|doc| renderer.render(&doc))
            .map_err(|error| error.code()),
        Err("resource_limit")
    );

    let doc = build(vec![leaf(Text(String::new())); 16_384]);

    assert_eq!(
        doc.finish()
            .map_err(markdown_renderer::Error::from)
            .and_then(|doc| renderer.render(&doc))
            .map_err(|error| error.code())
            .unwrap(),
        ""
    );

    let doc = build(vec![leaf(Text(String::new())); 16_385]);

    assert_eq!(
        doc.finish()
            .map_err(markdown_renderer::Error::from)
            .and_then(|doc| renderer.render(&doc))
            .map_err(|error| error.code()),
        Err("resource_limit")
    );

    let mut node = leaf(Text(String::new()));

    for _ in 1..64 {
        node = NodeInput::new(Span { start: 0, end: 0 }, Hidden, vec![node]);
    }

    let doc = build(vec![node.clone()]);

    assert_eq!(
        doc.finish()
            .map_err(markdown_renderer::Error::from)
            .and_then(|doc| renderer.render(&doc))
            .map_err(|error| error.code())
            .unwrap(),
        "hidden"
    );

    let doc = build(vec![NodeInput::new(
        Span { start: 0, end: 0 },
        Hidden,
        vec![node],
    )]);

    assert_eq!(
        doc.finish()
            .map_err(markdown_renderer::Error::from)
            .and_then(|doc| renderer.render(&doc))
            .map_err(|error| error.code()),
        Err("resource_limit")
    );

    let doc = DocumentBuilder::new("x".repeat(65_536));

    assert_eq!(
        doc.finish()
            .map_err(markdown_renderer::Error::from)
            .and_then(|doc| renderer.render(&doc))
            .map_err(|error| error.code())
            .unwrap(),
        ""
    );

    let doc = DocumentBuilder::new("x".repeat(65_537));

    assert_eq!(
        doc.finish()
            .map_err(markdown_renderer::Error::from)
            .and_then(|doc| renderer.render(&doc))
            .map_err(|error| error.code()),
        Err("resource_limit")
    );
}

#[test]
fn oversized_native_payload_is_rejected_before_a_handler_clones_it() {
    let mut plugin = RenderPlugin::new(&Declaration::new("payload boundary"));

    plugin
        .on::<Text>(|_, _, _, _| panic!("handler must not run"))
        .unwrap();

    let mut builder = RenderPresetBuilder::new();
    builder.add(&plugin).unwrap();
    let renderer = Renderer::new(&builder.build().unwrap());

    let document = DocumentBuilder::from_nodes(
        String::new(),
        vec![leaf(Text("x".repeat(
            markdown_ast::ValidationLimits::default().payload_bytes + 1,
        )))],
    );

    assert_eq!(
        document
            .finish()
            .map_err(markdown_renderer::Error::from)
            .and_then(|doc| renderer.render(&doc))
            .map_err(|error| error.code()),
        Err("resource_limit")
    );
}

#[test]
fn writer_charges_each_byte_once_through_deep_wrappers_and_bounds_captures() {
    use markdown_renderer::{Error, RenderLimits};
    let mut plugin = RenderPlugin::new(&Declaration::new("streaming"));

    plugin
        .on::<Text>(|text, _, _, output| output.push(&text.0))
        .unwrap();

    plugin
        .on::<Hidden>(|_, nodes, context, output| context.children(nodes, output))
        .unwrap();

    let mut builder = RenderPresetBuilder::new();
    builder.add(&plugin).unwrap();
    let mut root = leaf(Text("hello".into()));

    for _ in 1..64 {
        root = NodeInput::new(Span { start: 0, end: 0 }, Hidden, vec![root]);
    }

    let document = DocumentBuilder::from_nodes(String::new(), vec![root]);

    let document = document.finish().unwrap();
    let limits = RenderLimits {
        output_bytes: 5,
        work_bytes: 5,
    };

    let renderer = Renderer::new(&builder.build().unwrap()).with_limits(limits);

    assert_eq!(renderer.render(&document).unwrap(), "hello");

    plugin
        .replace::<Hidden>(|_, nodes, context, output| {
            output.push(&context.capture_children(nodes)?)
        })
        .unwrap();

    let mut builder = RenderPresetBuilder::new();
    builder.add(&plugin).unwrap();
    let captured = Renderer::new(&builder.build().unwrap()).with_limits(limits);

    assert!(matches!(
        captured.render(&document),
        Err(Error::ResourceLimit {
            resource: "work_bytes",
            limit: 5,
            actual: Some(10)
        })
    ));
}

#[test]
fn transparent_nodes_forward_deep_trees_and_leave_subtrees_to_handlers() {
    let mut plugin = RenderPlugin::new(&Declaration::new("transparent"));
    plugin.transparent::<Hidden>().unwrap();
    plugin
        .on::<Text>(|text, _, _, output| output.push(&text.0))
        .unwrap();

    let mut builder = RenderPresetBuilder::new();
    builder.add(&plugin).unwrap();
    let renderer = Renderer::new(&builder.build().unwrap());
    let span = Span { start: 0, end: 0 };
    let mut node = NodeInput::new(span, Text("a".into()), vec![leaf(Text("skipped".into()))]);

    for _ in 0..32_768 {
        node = NodeInput::new(span, Hidden, vec![node]);
    }

    let root = NodeInput::new(span, Hidden, vec![node, leaf(Text("b".into()))]);
    let document = DocumentBuilder::from_nodes(String::new(), vec![root, leaf(Text("c".into()))])
        .finish_with_limits(markdown_ast::ValidationLimits {
            depth: 40_000,
            nodes: 40_000,
            ..Default::default()
        })
        .unwrap();

    assert_eq!(renderer.render(&document).unwrap(), "abc");
}

#[test]
fn wrapping_and_replacing_a_transparent_handler_preserves_delegation() {
    let mut plugin = RenderPlugin::new(&Declaration::new("wrapped"));
    plugin.transparent::<Hidden>().unwrap();
    plugin
        .on::<Text>(|text, _, _, output| output.push(&text.0))
        .unwrap();

    plugin
        .wrap::<Hidden>(|_, output, next| {
            output.push("[")?;
            next(output)?;
            output.push("]")
        })
        .unwrap();

    let root = NodeInput::new(
        Span { start: 0, end: 0 },
        Hidden,
        vec![leaf(Text("x".into()))],
    );
    let document = DocumentBuilder::from_nodes(String::new(), vec![root])
        .finish()
        .unwrap();
    let render = |plugin: &RenderPlugin| {
        let mut builder = RenderPresetBuilder::new();
        builder.add(plugin).unwrap();
        Renderer::new(&builder.build().unwrap())
            .render(&document)
            .unwrap()
    };

    assert_eq!(render(&plugin), "[x]");
    plugin
        .replace::<Hidden>(|_, _, _, output| output.push("y"))
        .unwrap();

    assert_eq!(render(&plugin), "[y]");
}

#[test]
fn matching_node_ids_from_other_documents_resolve_their_own_payload_type() {
    let foreign = DocumentBuilder::from_nodes(String::new(), vec![leaf(Text("foreign".into()))])
        .finish()
        .unwrap();
    let local = DocumentBuilder::from_nodes(String::new(), vec![leaf(Hidden)])
        .finish()
        .unwrap();
    let mut plugin = RenderPlugin::new(&Declaration::new("snapshots"));
    plugin
        .on::<Text>(|text, _, _, output| output.push(&text.0))
        .unwrap();

    plugin
        .on::<Hidden>(move |_, _, context, output| {
            context.node(foreign.first_child().unwrap(), output)
        })
        .unwrap();

    let mut builder = RenderPresetBuilder::new();
    builder.add(&plugin).unwrap();
    let renderer = Renderer::new(&builder.build().unwrap());

    assert_eq!(renderer.render(&local).unwrap(), "foreign");
}
