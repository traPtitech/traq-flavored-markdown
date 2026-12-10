use markdown_ast::ValidationError;
use markdown_definitions::RegistrationError;

#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum Error {
    Validation(ValidationError),
    Registration(RegistrationError),
    InvalidPayload { expected: &'static str },
    Handler { message: String },
}

impl Error {
    pub fn resource(&self) -> Option<&'static str> {
        match self {
            Self::Validation(error) => error.resource(),
            _ => None,
        }
    }

    pub fn validation(&self) -> Option<&ValidationError> {
        match self {
            Self::Validation(error) => Some(error),
            _ => None,
        }
    }

    pub fn code(&self) -> &'static str {
        match self {
            Self::Validation(error) => error.code(),
            Self::Registration(error) => error.code(),
            Self::InvalidPayload { .. } => "invalid_payload",
            Self::Handler { .. } => "handler_error",
        }
    }
}

impl From<ValidationError> for Error {
    fn from(error: ValidationError) -> Self {
        Self::Validation(error)
    }
}

impl From<RegistrationError> for Error {
    fn from(error: RegistrationError) -> Self {
        Self::Registration(error)
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Validation(_) => f.write_str("extraction requires a valid document"),
            Self::Registration(_) => f.write_str("extraction handler registration failed"),
            Self::InvalidPayload { expected } => write!(f, "expected payload {expected}"),
            Self::Handler { message } => f.write_str(message),
        }
    }
}

impl std::error::Error for Error {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Validation(error) => Some(error),
            Self::Registration(error) => Some(error),
            _ => None,
        }
    }
}
