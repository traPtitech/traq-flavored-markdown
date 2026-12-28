use super::{DocumentInput, Error, Output, PreparedOutput, SyntaxDocument};
use markdown_parser::Document;
use std::{
    any::Any,
    collections::HashMap,
    hash::{Hash, Hasher},
    sync::Arc,
};

// The plan owns each token until all outputs are prepared, even if the handle was moved.
#[derive(Clone)]
struct SharedId(Arc<()>);

impl PartialEq for SharedId {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
}

impl Eq for SharedId {}

impl Hash for SharedId {
    fn hash<H: Hasher>(&self, state: &mut H) {
        Arc::as_ptr(&self.0).hash(state);
    }
}

#[derive(Default)]
pub struct Preparation {
    pub(super) syntax: bool,
    uses: Vec<usize>,
    slots: HashMap<SharedId, usize>,
}

impl Preparation {
    pub fn require_syntax(&mut self) {
        self.syntax = true;
    }

    pub(super) fn shared_uses(self) -> Vec<usize> {
        if self.uses.iter().any(|&count| count > 1) {
            self.uses
        } else {
            Vec::new()
        }
    }
}

pub struct Evaluation<'a> {
    input: DocumentInput<'a>,
    slots: Vec<Slot>,
}

struct Slot {
    remaining: usize,
    value: Option<Box<dyn Any>>,
}

impl<'a> Evaluation<'a> {
    pub(super) fn new(input: DocumentInput<'a>, uses: &[usize]) -> Self {
        Self {
            input,
            slots: uses
                .iter()
                .map(|&remaining| Slot {
                    remaining,
                    value: None,
                })
                .collect(),
        }
    }

    pub fn document(&self) -> &Document {
        match self.input {
            DocumentInput::Plain(document) => document,
            DocumentInput::WithSyntax(document) => document,
        }
    }

    pub fn syntax(&self) -> Option<&SyntaxDocument> {
        match self.input {
            DocumentInput::Plain(_) => None,
            DocumentInput::WithSyntax(document) => Some(document),
        }
    }
}

/// An explicit handle for reusing one output across a composite result.
#[derive(Clone)]
pub struct Shared<O> {
    id: SharedId,
    output: O,
}

impl<O> Shared<O> {
    pub(super) fn new(output: O) -> Self {
        Self {
            id: SharedId(Arc::new(())),
            output,
        }
    }
}

impl<O> Output for Shared<O>
where
    O: Output,
    O::Value: Clone + 'static,
{
    type Value = O::Value;
    type Prepared = PreparedShared<O::Prepared>;

    fn prepare(self, plan: &mut Preparation) -> Result<Self::Prepared, Error> {
        if let Some(&slot) = plan.slots.get(&self.id) {
            plan.uses[slot] += 1;
            return Ok(PreparedShared { slot, first: None });
        }

        let slot = plan.uses.len();
        plan.slots.insert(self.id, slot);
        plan.uses.push(1);

        Ok(PreparedShared {
            slot,
            first: Some(self.output.prepare(plan)?),
        })
    }
}

/// Slots hold only the values that will be used again in this evaluation.
pub struct PreparedShared<P> {
    slot: usize,
    first: Option<P>,
}

impl<P> PreparedOutput for PreparedShared<P>
where
    P: PreparedOutput,
    P::Value: Clone + 'static,
{
    type Value = P::Value;

    fn evaluate(&self, evaluation: &mut Evaluation<'_>) -> Result<Self::Value, Error> {
        if let Some(first) = &self.first {
            let value = first.evaluate(evaluation)?;
            let Some(slot) = evaluation.slots.get_mut(self.slot) else {
                return Ok(value);
            };

            slot.remaining -= 1;

            if slot.remaining > 0 {
                slot.value = Some(Box::new(value.clone()));
            }

            return Ok(value);
        }

        let slot = &mut evaluation.slots[self.slot];
        slot.remaining -= 1;

        if slot.remaining == 0 {
            let value = slot
                .value
                .take()
                .expect("prepared output evaluated in order");
            return Ok(*value
                .downcast::<Self::Value>()
                .expect("matching result type"));
        }

        Ok(slot
            .value
            .as_ref()
            .and_then(|value| value.downcast_ref::<Self::Value>())
            .expect("prepared output evaluated in order")
            .clone())
    }
}
