#![forbid(unsafe_code)]

use markdown_parser::SyntaxPlugin;
use markdown_traq_contracts::Feature;

pub mod references;
pub mod rules;
pub mod spacing;
pub mod spoiler;
pub mod stamp;

pub fn plugin(feature: Feature) -> &'static SyntaxPlugin {
    match feature {
        Feature::References => references::plugin(),
        Feature::Spacing => spacing::plugin(),
        Feature::Spoiler => spoiler::plugin(),
        Feature::Stamp => stamp::plugin(),
    }
}

pub fn variants(feature: Feature) -> &'static [(&'static str, &'static SyntaxPlugin)] {
    match feature {
        Feature::Spoiler => spoiler::variants(),
        Feature::References | Feature::Spacing | Feature::Stamp => &[],
    }
}
