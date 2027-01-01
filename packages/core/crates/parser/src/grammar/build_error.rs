#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum BuildError {
    Duplicate {
        element: String,
    },
    Missing {
        element: String,
    },
    DuplicateName {
        scope: String,
        name: String,
    },
    /// The final entry repeats the first rule to close the cycle.
    PrecedenceCycle {
        phase: super::ParsePhase,
        path: Vec<String>,
    },
}

impl BuildError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Duplicate { .. } => "duplicate_registration",
            Self::Missing { .. } => "missing_registration",
            Self::DuplicateName { .. } => "duplicate_name",
            Self::PrecedenceCycle { .. } => "cyclic_precedence",
        }
    }
}

impl std::fmt::Display for BuildError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Duplicate { element } => write!(f, "duplicate registration: {element}"),
            Self::Missing { element } => write!(f, "missing registration: {element}"),

            Self::PrecedenceCycle { phase, path } => {
                write!(f, "cyclic {phase} rule precedence: {}", path.join(" -> "))
            }
            Self::DuplicateName { scope, name } => {
                write!(f, "duplicate name {name:?} in {scope}")
            }
        }
    }
}

impl std::error::Error for BuildError {}
