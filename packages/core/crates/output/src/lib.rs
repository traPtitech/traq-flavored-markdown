//! Typed outputs for source parsing and existing documents.
#![forbid(unsafe_code)]

mod document;
mod parser;
mod processor;
mod shared;

pub use document::{Ast, AstWithSyntax, SyntaxDocument, ast};
pub use parser::{CompiledGrammar, Parser};
pub use processor::{DocumentInput, Processor};
pub use shared::{Evaluation, Preparation, Shared};

use markdown_parser::ParseError;
use std::{error, fmt, sync::Arc};

#[derive(Debug)]
#[non_exhaustive]
pub enum Error {
    Parse(ParseError),
    MissingSyntax,
    Output(Box<dyn error::Error + Send + Sync>),
}

impl Error {
    pub fn output(cause: impl error::Error + Send + Sync + 'static) -> Self {
        Self::Output(Box::new(cause))
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Parse(cause) => write!(f, "Markdown parsing failed: {cause}"),
            Self::MissingSyntax => f.write_str("The output requires a document with source syntax"),
            Self::Output(cause) => write!(f, "Markdown output failed: {cause}"),
        }
    }
}

impl error::Error for Error {
    fn source(&self) -> Option<&(dyn error::Error + 'static)> {
        match self {
            Self::Parse(cause) => Some(cause),
            Self::MissingSyntax => None,
            Self::Output(cause) => Some(cause.as_ref()),
        }
    }
}

/// A prepared output owns its settings. Borrowing clones the settings at preparation time.
/// Each occurrence runs independently unless it shares a handle from [`Output::shared`].
pub trait Output: Sized {
    type Value;
    type Prepared: PreparedOutput<Value = Self::Value>;

    fn prepare(self, plan: &mut Preparation) -> Result<Self::Prepared, Error>;

    /// Clones of this handle evaluate the output once per parse or process call.
    /// Each call to `shared` creates an independent handle.
    fn shared(self) -> Shared<Self>
    where
        Self::Value: Clone + 'static,
    {
        Shared::new(self)
    }

    fn map<T>(
        self,
        transform: impl Fn(Self::Value) -> T,
    ) -> Mapped<Self, impl Fn(Self::Value) -> Result<T, Error>> {
        Mapped {
            input: self,
            transform: Arc::new(move |value| Ok(transform(value))),
        }
    }

    /// A failed transformation stops this evaluation and preserves its source error.
    fn try_map<T, E>(
        self,
        transform: impl Fn(Self::Value) -> Result<T, E>,
    ) -> Mapped<Self, impl Fn(Self::Value) -> Result<T, Error>>
    where
        E: error::Error + Send + Sync + 'static,
    {
        Mapped {
            input: self,
            transform: Arc::new(move |value| transform(value).map_err(Error::output)),
        }
    }
}

impl<O: Output + Clone> Output for &O {
    type Value = O::Value;
    type Prepared = O::Prepared;

    fn prepare(self, plan: &mut Preparation) -> Result<Self::Prepared, Error> {
        self.clone().prepare(plan)
    }
}

/// A prepared output owns its settings and can be evaluated against successive documents.
/// Composite outputs evaluate each child once, in preparation order, stopping at the first error.
pub trait PreparedOutput {
    type Value;

    fn evaluate(&self, evaluation: &mut Evaluation<'_>) -> Result<Self::Value, Error>;
}

pub struct Mapped<O, F> {
    input: O,
    transform: Arc<F>,
}

impl<O: Clone, F> Clone for Mapped<O, F> {
    fn clone(&self) -> Self {
        Self {
            input: self.input.clone(),
            transform: self.transform.clone(),
        }
    }
}

impl<O: Output, F: Fn(O::Value) -> Result<T, Error>, T> Output for Mapped<O, F> {
    type Value = T;
    type Prepared = Mapped<O::Prepared, F>;

    fn prepare(self, plan: &mut Preparation) -> Result<Self::Prepared, Error> {
        Ok(Mapped {
            input: self.input.prepare(plan)?,
            transform: self.transform,
        })
    }
}

impl<O: PreparedOutput, F: Fn(O::Value) -> Result<T, Error>, T> PreparedOutput for Mapped<O, F> {
    type Value = T;

    fn evaluate(&self, evaluation: &mut Evaluation<'_>) -> Result<T, Error> {
        (self.transform)(self.input.evaluate(evaluation)?)
    }
}

macro_rules! tuple {
    ($($index:tt: $output:ident),+) => {
        impl<$($output: Output),+> Output for ($($output,)+) {
            type Value = ($($output::Value,)+);
            type Prepared = ($($output::Prepared,)+);

            fn prepare(self, plan: &mut Preparation) -> Result<Self::Prepared, Error> {
                Ok(($(self.$index.prepare(plan)?,)+))
            }
        }

        impl<$($output: PreparedOutput),+> PreparedOutput for ($($output,)+) {
            type Value = ($($output::Value,)+);

            fn evaluate(&self, evaluation: &mut Evaluation<'_>) -> Result<Self::Value, Error> {
                Ok(($(self.$index.evaluate(evaluation)?,)+))
            }
        }
    };
}

tuple!(0: A);
tuple!(0: A, 1: B);
tuple!(0: A, 1: B, 2: C);
tuple!(0: A, 1: B, 2: C, 3: D);
tuple!(0: A, 1: B, 2: C, 3: D, 4: E);
tuple!(0: A, 1: B, 2: C, 3: D, 4: E, 5: F);
tuple!(0: A, 1: B, 2: C, 3: D, 4: E, 5: F, 6: G);
tuple!(0: A, 1: B, 2: C, 3: D, 4: E, 5: F, 6: G, 7: H);
