use markdown_ast::{DocumentBuilder, NodeData, NodeInput, NodeRole, Span};
use markdown_definitions::PluginDeclaration as Declaration;
use markdown_renderer::RenderPlugin;
use markdown_renderer::RenderPresetBuilder;
use markdown_renderer::Renderer;
use std::sync::Arc;

#[derive(Clone, Debug, PartialEq)]
struct Text;

impl NodeData for Text {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Inline) }
    }

    fn payload_bytes(&self) -> usize {
        0
    }
}

#[derive(Clone, Debug, PartialEq)]
struct Other;

impl NodeData for Other {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Opaque) }
    }

    fn payload_bytes(&self) -> usize {
        0
    }
}

fn document<T: NodeData>(value: T) -> markdown_ast::Document {
    DocumentBuilder::from_nodes(
        String::new(),
        vec![NodeInput::leaf(Span { start: 0, end: 0 }, value)],
    )
    .finish()
    .unwrap()
}

fn renderer(plugin: &RenderPlugin) -> Renderer {
    let mut builder = RenderPresetBuilder::new();
    builder.add(plugin).unwrap();
    Renderer::new(&builder.build().unwrap())
}

#[test]
fn replacement_changes_only_the_selected_type_in_the_new_snapshot() {
    let old_config = Arc::new("old".to_owned());
    let old_weak = Arc::downgrade(&old_config);
    let mut plugin = RenderPlugin::new(&Declaration::new("configured"));

    plugin
        .on::<Text>(move |_, _, _, output| output.push(&old_config))
        .unwrap();

    plugin
        .on::<Other>(|_, _, _, output| output.push("other"))
        .unwrap();

    let old = renderer(&plugin);
    let config = Arc::new("new".to_owned());
    let weak = Arc::downgrade(&config);

    plugin
        .replace::<Text>(move |_, _, _, output| output.push(&config))
        .unwrap();

    assert!(
        plugin
            .on::<Text>(|_, _, _, output| output.push("duplicate"))
            .is_err()
    );

    let new = renderer(&plugin);
    drop(plugin);

    assert_eq!(
        old.render(&document(Text))
            .map_err(|error| error.code())
            .unwrap(),
        "old"
    );

    assert_eq!(
        new.render(&document(Text))
            .map_err(|error| error.code())
            .unwrap(),
        "new"
    );

    assert_eq!(
        new.render(&document(Other))
            .map_err(|error| error.code())
            .unwrap(),
        "other"
    );

    assert!(old_weak.upgrade().is_some());
    assert!(weak.upgrade().is_some());
    drop(old);

    assert!(old_weak.upgrade().is_none());
    assert!(weak.upgrade().is_some());
    drop(new);

    assert!(weak.upgrade().is_none());
}

#[test]
fn missing_replacement_is_atomic_and_does_not_register_a_handler() {
    let mut plugin = RenderPlugin::new(&Declaration::new("text"));

    plugin
        .on::<Text>(|_, _, _, output| output.push("unchanged"))
        .unwrap();

    let mut builder = RenderPresetBuilder::new();
    builder.add(&plugin).unwrap();

    assert_eq!(
        plugin
            .replace::<Other>(|_, _, _, output| output.push("unexpected"))
            .map_err(|error| error.code()),
        Err("missing_handler")
    );

    // Failure must not fork the registered implementation snapshot.
    builder
        .remove(&builder.registration(&plugin).unwrap())
        .unwrap();

    let renderer = renderer(&plugin);

    assert_eq!(
        renderer
            .render(&document(Other))
            .map_err(|error| error.code()),
        Err("unsupported_node")
    );

    assert_eq!(
        renderer
            .render(&document(Text))
            .map_err(|error| error.code())
            .unwrap(),
        "unchanged"
    );
}

#[test]
fn wrappers_follow_replacements_without_changing_previous_snapshots() {
    let mut plugin = RenderPlugin::new(&Declaration::new("wrapped"));

    plugin
        .on::<Text>(|_, _, _, output| output.push("base"))
        .unwrap();

    plugin
        .wrap::<Text>(|_, output, next| {
            output.push("(")?;
            next(output)?;
            output.push(")")
        })
        .unwrap();

    let initial = renderer(&plugin);

    plugin
        .replace::<Text>(|_, _, _, output| output.push("updated"))
        .unwrap();

    plugin
        .wrap::<Text>(|_, output, next| {
            output.push("[")?;
            next(output)?;
            output.push("]")
        })
        .unwrap();

    let updated = renderer(&plugin);

    plugin
        .replace::<Text>(|_, _, _, output| output.push("last"))
        .unwrap();

    assert_eq!(initial.render(&document(Text)).unwrap(), "(base)");
    assert_eq!(updated.render(&document(Text)).unwrap(), "[(updated)]");
    assert_eq!(
        renderer(&plugin).render(&document(Text)).unwrap(),
        "[(last)]"
    );
}

#[test]
fn wrapping_requires_an_existing_handler_and_can_skip_it() {
    let mut plugin = RenderPlugin::new(&Declaration::new("selective"));

    assert_eq!(
        plugin.wrap::<Text>(|_, _, _| Ok(())).unwrap_err().code(),
        "missing_handler"
    );

    plugin
        .on::<Text>(|_, _, _, _| panic!("unexpected delegation"))
        .unwrap();

    plugin
        .wrap::<Text>(|_, output, _| output.push("hidden"))
        .unwrap();

    assert_eq!(renderer(&plugin).render(&document(Text)).unwrap(), "hidden");
}

#[test]
fn delegation_streams_into_the_same_output_and_work_budget() {
    use markdown_renderer::{Error, RenderLimits};

    let mut plugin = RenderPlugin::new(&Declaration::new("bounded"));
    plugin
        .on::<Text>(|_, _, _, output| output.push("x"))
        .unwrap();

    plugin
        .wrap::<Text>(|_, output, next| {
            output.push(">")?;
            next(output)
        })
        .unwrap();

    let render = |output_bytes, work_bytes| {
        renderer(&plugin)
            .with_limits(RenderLimits {
                output_bytes,
                work_bytes,
            })
            .render(&document(Text))
    };

    assert_eq!(render(2, 2).unwrap(), ">x");

    for (result, expected) in [(render(1, 2), "output_bytes"), (render(2, 1), "work_bytes")] {
        assert!(matches!(
            result,
            Err(Error::ResourceLimit { resource, limit: 1, actual: Some(2) }) if resource == expected
        ));
    }
}
