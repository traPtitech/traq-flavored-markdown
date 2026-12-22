use markdown_parser::Parser;
use traq_markdown_features::GrammarProfile;

pub fn parser(profile: GrammarProfile) -> Parser {
    profile.grammar_builder().unwrap().build_parser().unwrap()
}
