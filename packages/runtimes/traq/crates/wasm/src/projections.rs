use crate::{buffers::IO, contract, grammar};
use markdown_runtime_wire::Error;
use std::{cell::RefCell, collections::VecDeque};
use traq_markdown_wire::{
    DocumentProcessor, DocumentProjections, ProjectionConsumers, ProjectionOptions, ProjectionPlan,
    limits::{MAX_INPUT, MAX_PROJECTION_JOBS},
};

// The host owns each parser's options. Eviction only costs a new preparation.
const MAX_CACHED_PLANS: usize = 32;

struct CachedPlan {
    id: u32,
    request_bytes: usize,
    plan: ProjectionPlan,
}

#[derive(Default)]
pub(super) struct Projections {
    consumers: ProjectionConsumers,
    plans: VecDeque<CachedPlan>,
}

impl Projections {
    fn prepare(&mut self, id: u32, request: &str) -> Result<(), Error> {
        let plan = self
            .consumers
            .prepare(ProjectionOptions::decode(request)?)?;

        self.remove(id);
        self.plans.push_front(CachedPlan {
            id,
            request_bytes: request.len(),
            plan,
        });

        // Repeated jobs cost slots even when they share a single consumer.
        let mut bytes = 0;
        let mut jobs = 0;
        let keep = self
            .plans
            .iter()
            .take(MAX_CACHED_PLANS)
            .take_while(|entry| {
                bytes += entry.request_bytes;
                jobs += entry.plan.consumer_count();
                bytes <= MAX_INPUT && jobs <= MAX_PROJECTION_JOBS
            })
            .count();

        self.plans.truncate(keep);
        Ok(())
    }

    fn get(&mut self, id: u32) -> Result<&ProjectionPlan, Error> {
        let entry = self.remove(id).ok_or_else(Error::not_configured)?;
        self.plans.push_front(entry);

        Ok(&self.plans[0].plan)
    }

    fn remove(&mut self, id: u32) -> Option<CachedPlan> {
        let index = self.plans.iter().position(|entry| entry.id == id)?;
        self.plans.remove(index)
    }
}

fn check_id(id: u32) -> Result<(), Error> {
    if id == 0 || id > i32::MAX as u32 {
        return Err(Error::request("expected a positive parser ID"));
    }

    Ok(())
}

pub(super) fn prepare_parser(id: u32) -> u32 {
    IO.with_borrow_mut(|io| {
        let result = grammar::with_projections(|_, projections| {
            check_id(id)?;
            projections.prepare(id, io.source()?)?;
            Ok(contract::configured())
        });

        io.reply(&result);
        io.output_len()
    })
}

pub(super) fn parse_prepared(id: u32, mode: u32) -> u32 {
    IO.with_borrow_mut(|io| {
        let result = grammar::with_projections(|grammar, projections| {
            check_id(id)?;
            let mode = mode.try_into()?;
            let source = io.source()?;

            projections.get(id)?.execute(grammar, source, mode)
        });

        io.reply_binary(result);
        io.output_len()
    })
}

pub(super) fn drop_parser(id: u32) -> u32 {
    IO.with_borrow_mut(|io| {
        let result = grammar::with_projections(|_, projections| {
            check_id(id)?;
            projections.remove(id);
            Ok(contract::configured())
        });

        io.reply(&result);
        io.output_len()
    })
}

thread_local! {
    static PROCESSOR: RefCell<Option<DocumentProcessor>> = const { RefCell::new(None) };
}

pub(super) fn configure_processor() -> u32 {
    IO.with_borrow_mut(|io| {
        let result = io
            .source()
            .and_then(DocumentProcessor::prepare)
            .map(|processor| {
                PROCESSOR.set(Some(processor));
                contract::configured()
            });

        io.reply(&result);
        io.output_len()
    })
}

pub(super) fn process() -> u32 {
    IO.with_borrow_mut(|io| {
        let result = PROCESSOR.with_borrow(|processor| {
            let processor = processor.as_ref().ok_or_else(Error::not_configured)?;
            processor.process(&io.document()?)
        });

        io.reply_binary(result);
        io.output_len()
    })
}

pub(super) fn project_document(mode: u32) -> u32 {
    IO.with_borrow_mut(|io| {
        let result = grammar::with_projections(|grammar, projections| {
            let request = DocumentProjections::decode(io.source()?)?;
            request.execute(grammar, mode.try_into()?, &mut projections.consumers)
        });

        io.reply_binary(result);
        io.output_len()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn large_requests_and_many_distinct_consumers_evict_older_plans() {
        let mut projections = Projections::default();
        let empty = r#"{"ast":true,"jobs":[]}"#;
        let large = empty.to_owned() + &" ".repeat(MAX_INPUT - empty.len());

        projections.prepare(1, empty).unwrap();
        projections.prepare(2, &large).unwrap();
        assert!(projections.get(1).is_err());
        assert!(projections.get(2).is_ok());

        let jobs: Vec<_> = (0..MAX_PROJECTION_JOBS)
            .map(|index| {
                json!({"kind": "extract", "options": {"origin": format!("https://{index}.example")}})
            })
            .collect();
        let full = json!({"ast":false,"jobs":jobs}).to_string();
        projections.prepare(3, &full).unwrap();
        assert!(projections.get(2).is_err());
        assert_eq!(
            projections.get(3).unwrap().consumer_count(),
            MAX_PROJECTION_JOBS
        );

        let last = r#"{"ast":false,"jobs":[{"kind":"unembedReferences"}]}"#;
        projections.prepare(4, last).unwrap();
        assert!(projections.get(3).is_err());
        assert!(projections.get(4).is_ok());
    }
}
