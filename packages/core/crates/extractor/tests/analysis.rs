use markdown_ast::{DocumentBuilder, NodeInput, Span};
use markdown_extractor::{
    AnalysisContext, Collector, Error, ExtractionPlugin, ExtractionPresetBuilder, Extractor,
    collect,
};

#[markdown_definitions::node(role = Opaque, children = Any)]
#[derive(Debug, Clone, PartialEq)]
struct Item;

#[derive(Default)]
struct Depths(Vec<(usize, usize)>);

impl<'a> Collector<'a> for Depths {
    type Output = Vec<(usize, usize)>;
    type Scope = usize;
    type Error = Error;

    fn initial(&self) -> usize {
        0
    }

    fn observe(&mut self, context: AnalysisContext<'a>, inherited: &usize) -> Result<usize, Error> {
        self.0.push((context.visit.node.span().start, *inherited));
        Ok(inherited + 1)
    }

    fn finish(self, _: &'a str) -> Result<Self::Output, Error> {
        Ok(self.0)
    }
}

#[test]
fn typed_handlers_and_scoped_collectors_share_source_and_location() {
    let document = DocumentBuilder::from_nodes(
        "abc".into(),
        vec![
            NodeInput::new(
                Span { start: 0, end: 2 },
                Item,
                vec![NodeInput::leaf(Span { start: 1, end: 2 }, Item)],
            ),
            NodeInput::leaf(Span { start: 2, end: 3 }, Item),
        ],
    )
    .finish()
    .unwrap();

    let mut plugin = ExtractionPlugin::<Vec<String>>::new(
        &markdown_definitions::PluginDeclaration::new("source"),
    );

    plugin
        .on::<Item>(|_, context, result| {
            result.push(context.text().into());
            Ok(())
        })
        .unwrap();

    let mut builder = ExtractionPresetBuilder::new();
    builder.add(&plugin).unwrap();
    let extractor = Extractor::new(&builder.build().unwrap());
    let collectors = (Depths::default(), extractor.collector::<Error>());
    let (depths, text) = collect(&document, collectors).unwrap();

    assert_eq!(depths, [(0, 0), (1, 1), (2, 0)]);
    assert_eq!(text, ["ab", "b", "c"]);
}

struct Probe<'a> {
    fail_on_visit: bool,
    finished: &'a std::cell::Cell<bool>,
}

impl<'a> Collector<'a> for Probe<'_> {
    type Output = &'a str;
    type Scope = ();
    type Error = &'static str;

    fn initial(&self) {}

    fn observe(&mut self, _: AnalysisContext<'a>, _: &()) -> Result<(), Self::Error> {
        if self.fail_on_visit {
            return Err("visit failed");
        }

        Ok(())
    }

    fn finish(self, source: &'a str) -> Result<&'a str, Self::Error> {
        self.finished.set(true);
        Ok(source)
    }
}

#[test]
fn a_failed_visit_skips_finalization_for_the_whole_pair() {
    let document = DocumentBuilder::from_nodes(
        "x".into(),
        vec![NodeInput::leaf(Span { start: 0, end: 1 }, Item)],
    )
    .finish()
    .unwrap();

    let finished = std::cell::Cell::new(false);
    let probe = |fail_on_visit| Probe {
        fail_on_visit,
        finished: &finished,
    };

    assert_eq!(
        collect(&document, (probe(false), probe(true))),
        Err("visit failed")
    );
    assert!(!finished.get());

    let source = collect(&document, probe(false)).unwrap();
    assert!(finished.get());
    assert!(std::ptr::eq(source, document.source()));
}
