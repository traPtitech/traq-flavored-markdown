use super::{Error, Evaluation, Preparation};

pub trait Prepare: Sized {
    type Prepared: PreparedOutput;

    fn prepare(self, plan: &mut Preparation) -> Result<Self::Prepared, Error>;
}

/// Composite outputs visit each child once in preparation order, stopping at the first error.
pub trait PreparedOutput {
    type Value;

    fn evaluate(&self, evaluation: &mut Evaluation<'_>) -> Result<Self::Value, Error>;
}
