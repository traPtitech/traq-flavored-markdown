use markdown_extractor::ExtractionPlugin;
use markdown_extractor::Result;
use markdown_traq_contracts::{Embedding, EmbeddingKind, Reference, ReferenceKind};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "snake_case")]
pub enum EmbeddedKind {
    User,
    Group,
    Channel,
    File,
    Message,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EmbeddedInfo {
    pub raw: String,
    #[serde(rename = "type")]
    pub kind: EmbeddedKind,
    pub id: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct References {
    pub mentions: Vec<String>,
    pub group_mentions: Vec<String>,
    pub channel_links: Vec<String>,
    pub embeddings: Vec<EmbeddedInfo>,
}

/// Repeated calls share the default implementation; editing a value is isolated.
pub fn plugin() -> ExtractionPlugin<References> {
    static PLUGIN: std::sync::LazyLock<ExtractionPlugin<References>> =
        std::sync::LazyLock::new(|| build().expect("valid reference extraction plugin"));

    PLUGIN.clone()
}

fn build() -> Result<ExtractionPlugin<References>> {
    let mut plugin =
        ExtractionPlugin::<References>::new(&markdown_traq_contracts::declarations().references);

    plugin.on::<Reference>(|reference, _, result| {
        result.record_reference(reference);
        Ok(())
    })?;

    plugin.on::<Embedding>(|embedding, _, result| {
        result.record_embedding(embedding);
        Ok(())
    })?;

    Ok(plugin)
}

impl References {
    /// Match a direct mention or a mention of one of the user's groups.
    pub fn mentions_user<'a>(
        &self,
        user_id: &str,
        group_ids: impl IntoIterator<Item = &'a str>,
    ) -> bool {
        self.mentions.iter().any(|id| id == user_id)
            || group_ids
                .into_iter()
                .any(|group| self.group_mentions.iter().any(|id| id == group))
    }

    fn record_reference(&mut self, reference: &Reference) {
        if !reference.id.is_empty() {
            self.embeddings.push(EmbeddedInfo {
                raw: reference.label.clone(),
                kind: match reference.kind {
                    ReferenceKind::User => EmbeddedKind::User,
                    ReferenceKind::Group => EmbeddedKind::Group,
                    ReferenceKind::Channel => EmbeddedKind::Channel,
                },
                id: reference.id.as_str().to_owned(),
            });
        }

        if let Some(id) = reference.id.canonical() {
            let ids = match reference.kind {
                ReferenceKind::User => &mut self.mentions,
                ReferenceKind::Group => &mut self.group_mentions,
                ReferenceKind::Channel => &mut self.channel_links,
            };

            ids.push(id.to_string());
        }
    }

    fn record_embedding(&mut self, embedding: &Embedding) {
        if !embedding.id.is_empty() {
            self.embeddings.push(EmbeddedInfo {
                raw: embedding.label.clone(),
                kind: match embedding.kind {
                    EmbeddingKind::File => EmbeddedKind::File,
                    EmbeddingKind::Message => EmbeddedKind::Message,
                },
                id: embedding.id.as_str().to_owned(),
            });
        }
    }
}
