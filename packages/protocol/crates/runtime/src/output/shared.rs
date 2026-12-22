use super::{Error, Output, PreparedOutput, SyntaxDocument};
use markdown_parser::Document;
use std::{
    any::{Any, TypeId, type_name},
    collections::HashMap,
    ptr,
};

#[derive(Default)]
pub struct Preparation {
    pub(super) syntax: bool,
    uses: Vec<usize>,
    borrowed: HashMap<(usize, &'static str, TypeId), usize>,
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

pub struct Evaluation {
    document: Document,
    syntax: Option<SyntaxDocument>,
    slots: Vec<Slot>,
}

struct Slot {
    remaining: usize,
    value: Option<Box<dyn Any>>,
}

impl Evaluation {
    pub(super) fn new(document: Document, syntax: Option<SyntaxDocument>, uses: &[usize]) -> Self {
        Self {
            document,
            syntax,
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
        &self.document
    }

    pub fn syntax(&self) -> Option<&SyntaxDocument> {
        self.syntax.as_ref()
    }
}

/// Slots hold only the values that will be used again in this parse.
pub struct Shared<P> {
    slot: usize,
    first: Option<P>,
}

impl<O> Output for &O
where
    O: Output + Clone,
    O::Value: Clone + 'static,
{
    type Value = O::Value;
    type Prepared = Shared<O::Prepared>;

    fn prepare(self, plan: &mut Preparation) -> Result<Self::Prepared, Error> {
        // Addresses are compared only while all borrowed inputs are alive. A tuple
        // and its first element can occupy the same address.
        let key = (
            ptr::from_ref(self).addr(),
            type_name::<O>(),
            TypeId::of::<O::Value>(),
        );
        if let Some(&slot) = plan.borrowed.get(&key) {
            plan.uses[slot] += 1;
            return Ok(Shared { slot, first: None });
        }

        let slot = plan.uses.len();
        plan.borrowed.insert(key, slot);
        plan.uses.push(1);

        Ok(Shared {
            slot,
            first: Some(self.clone().prepare(plan)?),
        })
    }
}

impl<P> PreparedOutput for Shared<P>
where
    P: PreparedOutput,
    P::Value: Clone + 'static,
{
    type Value = P::Value;

    fn evaluate(&self, evaluation: &mut Evaluation) -> Result<Self::Value, Error> {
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
