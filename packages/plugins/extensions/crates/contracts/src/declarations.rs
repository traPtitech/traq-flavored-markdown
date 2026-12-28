use crate::Feature;
use markdown_definitions::PluginDeclaration;
use std::sync::LazyLock;

macro_rules! declare_extensions {
    ($($feature:ident => $member:ident),+ $(,)?) => {
        pub struct PluginDeclarations {
            $(pub $member: PluginDeclaration,)+
        }

        impl Feature {
            pub const ALL: &[Self] = &[$(Self::$feature),+];

            pub const fn key(self) -> &'static str {
                match self {
                    $(Self::$feature => concat!("extensions/", stringify!($member)),)+
                }
            }

            pub const fn member(self) -> &'static str {
                match self {
                    $(Self::$feature => stringify!($member),)+
                }
            }
        }

        pub fn declarations() -> &'static PluginDeclarations {
            static CONTRACTS: LazyLock<PluginDeclarations> = LazyLock::new(|| {
                let extensions = PluginDeclaration::group("extensions");

                PluginDeclarations {
                    $($member: extensions.plugin(Feature::$feature.member()),)+
                }
            });

            &CONTRACTS
        }
    };
}

declare_extensions! {
    Math => math,
    Table => table,
    Mark => mark,
    Strikethrough => strikethrough,
    Linkify => linkify,
}
