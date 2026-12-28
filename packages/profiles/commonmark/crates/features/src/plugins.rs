//! Portable choices used before a syntax implementation is loaded.

pub mod commonmark {
    use markdown_grammar::Plugin;

    macro_rules! declare {
        (block: [$($block:ident),+], inline: [$($inline:ident),+]) => {
            declare!(core, $($block,)+ $($inline,)+ html);
        };
        ($($feature:ident),+) => {
            $(pub const fn $feature() -> Plugin<'static> {
                const { Plugin::new(concat!("commonmark/", stringify!($feature))).unwrap() }
            })+

            pub(crate) const ALL: &[Plugin<'static>] = &[$($feature()),+];
        };
    }

    markdown_commonmark_contracts::syntax_features!(declare);
}
