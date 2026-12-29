use crate::{CompiledRules, GrammarBuilder, Parser, syntax::commonmark};
use std::sync::LazyLock;

pub fn commonmark_syntax() -> &'static commonmark::Syntax {
    traq_markdown_features::commonmark_syntax()
}

pub fn builder() -> GrammarBuilder {
    traq_markdown_features::GrammarProfile::TraqV1
        .grammar_builder()
        .expect("valid profile definition")
}

pub fn grammar() -> &'static CompiledRules {
    static GRAMMAR: LazyLock<CompiledRules> =
        LazyLock::new(|| builder().build().expect("valid V1 profile"));

    &GRAMMAR
}

pub fn parser() -> Parser {
    Parser::new(grammar())
}
