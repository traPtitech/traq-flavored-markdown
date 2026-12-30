//! Hosts resolve ordered prefixes locally against the original Markdown.
use markdown_traq_contracts::ReferenceKind;
use serde::{Serialize, Serializer, ser::Error as _};
use traq_markdown_processing::embedding;

#[derive(Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(deny_unknown_fields)]
pub struct ReferenceEmbeddingPlan {
    #[serde(serialize_with = "serialize_targets")]
    #[cfg_attr(
        feature = "contracts",
        schemars(with = "Vec<ReferenceEmbeddingTarget<'_>>")
    )]
    targets: embedding::ReferenceEmbeddingPlan,
}

#[derive(Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(deny_unknown_fields)]
struct ReferenceEmbeddingTarget<'a> {
    start: u32,
    raw: &'a str,
    prefixes: Vec<ReferenceEmbeddingPrefix>,
}

#[derive(Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(deny_unknown_fields)]
struct ReferenceEmbeddingPrefix {
    end: u32,
    name: String,
    kinds: &'static [ReferenceKind],
}

// Stream one target at a time so the reply byte limit bounds prefix expansion.
fn serialize_targets<S: Serializer>(
    plan: &embedding::ReferenceEmbeddingPlan,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    use serde::ser::SerializeSeq;

    let mut targets = serializer.serialize_seq(None)?;

    for target in plan.targets() {
        let start = u32::try_from(target.start()).map_err(S::Error::custom)?;
        let prefixes = target
            .prefixes()
            .map(|prefix| {
                let end =
                    u32::try_from(target.start() + prefix.raw.len()).map_err(S::Error::custom)?;

                Ok(ReferenceEmbeddingPrefix {
                    end,
                    name: prefix.name,
                    kinds: prefix.kinds,
                })
            })
            .collect::<Result<_, S::Error>>()?;

        targets.serialize_element(&ReferenceEmbeddingTarget {
            start,
            raw: target.raw(),
            prefixes,
        })?;
    }

    targets.end()
}

#[cfg(feature = "runtime")]
impl ReferenceEmbeddingPlan {
    pub(crate) fn project(
        document: &markdown_ast::Document,
    ) -> traq_markdown_processing::Result<Self> {
        Ok(Self {
            targets: embedding::plan(document)?,
        })
    }
}
