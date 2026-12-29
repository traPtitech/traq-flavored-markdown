//! Document sections requested alongside native projections.
#[derive(serde::Deserialize, serde::Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub enum DocumentOutput {
    Omit,
    Plain,
    WithSyntax,
}
