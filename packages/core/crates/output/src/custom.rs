use super::{Error, Evaluation, Preparation, Prepare, PreparedOutput};
use markdown_parser::Document;
use std::error;

/// A custom consumer definition. Cloning it copies the callbacks.
#[derive(Clone)]
pub struct CustomOutput<F, G> {
    create: F,
    evaluate: G,
}

/// Initializes one consumer per preparation and borrows it for each document.
///
/// ```
/// use markdown_output::{Processor, prepared};
/// use std::convert::Infallible;
///
/// let occurrences = prepared(
///     || Ok::<_, Infallible>(String::from("hello")),
///     |word, document| Ok(document.source().matches(word.as_str()).count()),
/// );
/// let processor = Processor::prepare(occurrences)?;
/// # Ok::<(), markdown_output::Error>(())
/// ```
pub fn prepared<C, T, E, F, G>(create: F, evaluate: G) -> CustomOutput<F, G>
where
    F: FnOnce() -> Result<C, E>,
    G: Fn(&C, &Document) -> Result<T, E>,
    E: error::Error + Send + Sync + 'static,
{
    CustomOutput { create, evaluate }
}

impl<C, T, E, F, G> Prepare for CustomOutput<F, G>
where
    F: FnOnce() -> Result<C, E>,
    G: Fn(&C, &Document) -> Result<T, E>,
    E: error::Error + Send + Sync + 'static,
{
    type Prepared = Consumer<C, G>;

    fn prepare(self, _: &mut Preparation) -> Result<Self::Prepared, Error> {
        Ok(Consumer {
            state: (self.create)().map_err(Error::output)?,
            evaluate: self.evaluate,
        })
    }
}

pub struct Consumer<C, G> {
    state: C,
    evaluate: G,
}

impl<C, T, E, G> PreparedOutput for Consumer<C, G>
where
    G: Fn(&C, &Document) -> Result<T, E>,
    E: error::Error + Send + Sync + 'static,
{
    type Value = T;

    fn evaluate(&self, evaluation: &mut Evaluation<'_>) -> Result<T, Error> {
        (self.evaluate)(&self.state, evaluation.document()).map_err(Error::output)
    }
}
