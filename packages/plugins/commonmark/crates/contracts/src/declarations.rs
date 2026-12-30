use markdown_definitions::PluginDeclaration;
use std::sync::LazyLock;

/// Individual syntax switches share the node contracts owned by core.
#[macro_export]
macro_rules! syntax_features {
    ($consumer:path) => {
        $consumer! {
            block: [fence, indented, heading, thematic, quote, list],
            inline: [escape, code, emphasis, link, image, autolink, entity, newline]
        }
    };
}

macro_rules! declare_plugins {
    (block: [$($block:ident),+], inline: [$($inline:ident),+]) => {
        pub struct PluginDeclarations {
            pub core: PluginDeclaration,
            $(pub $block: PluginDeclaration,)+
            $(pub $inline: PluginDeclaration,)+
            pub html: PluginDeclaration,
            pub references: PluginDeclaration,
        }

        impl PluginDeclarations {
            /// The host SDKs expose the selectable plugins in declaration order.
            pub fn syntax_exports(&self) -> impl Iterator<Item = &PluginDeclaration> {
                [
                    &self.core,
                    $(&self.$block,)+
                    $(&self.$inline,)+
                    &self.html,
                ].into_iter()
            }
        }

        pub fn declarations() -> &'static PluginDeclarations {
            static PLUGINS: LazyLock<PluginDeclarations> = LazyLock::new(|| {
                let commonmark = PluginDeclaration::group(crate::Feature::GROUP);

                PluginDeclarations {
                    core: commonmark.plugin("core"),
                    $($block: commonmark.plugin(stringify!($block)),)+
                    $($inline: commonmark.plugin(stringify!($inline)),)+
                    html: commonmark.plugin("html"),
                    references: commonmark.plugin("references"),
                }
            });

            &PLUGINS
        }
    };
}

syntax_features!(declare_plugins);
