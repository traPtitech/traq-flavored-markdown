//! Host-visible roles of the prepared-output extension.
use markdown_contract_export::{
    Input, Operation, Output, Result, WasmExport,
    WasmType::{self, I32},
};
use serde::Serialize;

#[derive(Clone, Copy, Serialize)]
pub struct Role {
    #[serde(skip)]
    name: &'static str,
    input: Input,
    params: &'static [WasmType],
    result: Output,
}

impl Role {
    const fn new(
        name: &'static str,
        input: Input,
        params: &'static [WasmType],
        result: Output,
    ) -> Self {
        Self {
            name,
            input,
            params,
            result,
        }
    }

    /// The implementation supplies the actual export and its schema registrations.
    pub fn bind(
        self,
        export: WasmExport,
        configure: impl FnOnce(Operation) -> Operation,
    ) -> Result<(&'static str, Operation)> {
        export.check_signature(self.name, self.params, &[I32])?;
        let operation = configure(export.operation(self.input, self.result));

        if operation.input != self.input || operation.result != self.result {
            return Err(format!("{}: changed projection role", self.name).into());
        }

        Ok((self.name, operation))
    }
}

pub const PREPARE_PARSER: Role =
    Role::new("prepareParser", Input::Json, &[I32], Output::Configuration);
pub const PARSE_PREPARED: Role = Role::new(
    "parsePrepared",
    Input::Text,
    &[I32, I32],
    Output::Processing,
);
pub const DROP_PARSER: Role = Role::new("dropParser", Input::Text, &[I32], Output::Configuration);
pub const CONFIGURE_PROCESSOR: Role = Role::new(
    "configureProcessor",
    Input::Json,
    &[],
    Output::Configuration,
);
pub const PROCESS: Role = Role::new("process", Input::Document, &[], Output::Processing);

pub const ROLES: [Role; 5] = [
    PREPARE_PARSER,
    PARSE_PREPARED,
    DROP_PARSER,
    CONFIGURE_PROCESSOR,
    PROCESS,
];

impl Role {
    pub fn name(self) -> &'static str {
        self.name
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preparation_and_release_require_distinct_input_encodings() {
        let export = WasmExport::new("prepare", &[I32], &[I32]);
        let (_, prepare) = PREPARE_PARSER.bind(export, |op| op).unwrap();
        let export = WasmExport::new("drop", &[I32], &[I32]);
        let (_, drop) = DROP_PARSER.bind(export, |op| op).unwrap();

        assert_eq!(prepare.input, Input::Json);
        assert_eq!(drop.input, Input::Text);
        assert_eq!(prepare.result, Output::Configuration);
        assert_eq!(drop.result, Output::Configuration);
    }

    #[test]
    fn binding_rejects_mismatched_parameters_results_and_roles() {
        let missing_mode = WasmExport::new("parse", &[I32], &[I32]);
        let missing_result = WasmExport::new("parse", &[I32, I32], &[]);
        let correct = WasmExport::new("parse", &[I32, I32], &[I32]);

        for export in [missing_mode, missing_result] {
            let error = PARSE_PREPARED.bind(export, |op| op).unwrap_err();
            assert!(error.to_string().contains("parsePrepared"));
        }

        let invalid = PARSE_PREPARED.bind(correct, |mut op| {
            op.input = Input::Document;
            op
        });

        assert!(invalid.is_err());
    }
}
