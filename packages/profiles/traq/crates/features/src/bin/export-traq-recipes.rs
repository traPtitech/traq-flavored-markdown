use std::{collections::BTreeMap, io};
use traq_markdown_features::{GrammarProfile, minimal, syntax_catalog};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let profiles = [
        ("minimal", minimal()),
        ("commonmark", GrammarProfile::Commonmark.selection()),
        ("v1", GrammarProfile::TraqV1.selection()),
    ];

    let mut recipes = BTreeMap::new();

    for (name, grammar) in &profiles {
        grammar.builder(syntax_catalog())?.resolve()?;
        recipes.insert(name, grammar.configuration());
    }

    serde_json::to_writer(io::stdout().lock(), &recipes)?;

    Ok(())
}
