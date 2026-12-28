//! Runtime-independent selections for the traQ profile.

pub use markdown_commonmark_features::plugins::commonmark;
pub use markdown_standard_features::extensions;

pub mod traq {
    use markdown_grammar::Plugin;
    pub use markdown_traq_contracts::{SpoilerDelimiter, SpoilerOptions};

    pub const fn spoiler(options: SpoilerOptions) -> Plugin<'static> {
        let plugin = const { Plugin::new("traq/spoiler").unwrap() };

        match options.delimiter {
            Some(delimiter) => plugin.with_variant(delimiter.variant()).unwrap(),
            None => plugin,
        }
    }

    pub const fn references() -> Plugin<'static> {
        const { Plugin::new("traq/references").unwrap() }
    }

    pub const fn stamp() -> Plugin<'static> {
        const { Plugin::new("traq/stamp").unwrap() }
    }

    pub const fn spacing() -> Plugin<'static> {
        const { Plugin::new("traq/spacing").unwrap() }
    }
}

#[cfg(test)]
mod tests {
    use super::traq::{SpoilerDelimiter, SpoilerOptions, spoiler};

    #[test]
    fn an_explicit_spoiler_delimiter_survives_an_unspecified_selection() {
        let implicit = spoiler(SpoilerOptions::default());
        let explicit = spoiler(SpoilerOptions {
            delimiter: Some(SpoilerDelimiter::Bang),
        });

        assert_eq!(implicit.variant(), None);
        assert_eq!(explicit.variant(), Some("bang"));

        let v1 = crate::v1();
        assert_eq!(v1.with(implicit), v1);
        assert_ne!(v1.without(explicit).with(implicit), v1);
        assert_eq!(v1.without(implicit).with(explicit), v1);
    }
}
