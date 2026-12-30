use crate::{PluginDeclaration, WireTypeKey};
use std::any::TypeId;

/// A plugin-owned native payload identity paired with its persisted key.
#[derive(Debug, Clone)]
pub struct PayloadContract {
    pub native: TypeId,
    pub kind: String,
}

impl PayloadContract {
    pub fn of<T: WireTypeKey + 'static>() -> Self {
        Self {
            native: TypeId::of::<T>(),
            kind: T::wire_key(),
        }
    }
}

/// Contracts describe available payloads independently of syntax and rendering.
#[derive(Debug)]
pub struct FeatureContract {
    pub declaration: &'static PluginDeclaration,
    pub payloads: Vec<PayloadContract>,
}

#[doc(hidden)]
#[macro_export]
macro_rules! nodes_from_features {
    ($consumer:ident; $group:literal; $( $feature:ident => $member:ident; [ $($payload:ty => $kind:literal),* $(,)? ] ),+ $(,)?) => {
        $consumer! { $group; $($($payload => $kind,)*)+ }
    };
}

/// Define a plugin's typed feature contracts from its sole payload catalog.
#[macro_export]
macro_rules! define_feature_contracts {
    ($group:literal; $( $feature:ident => $member:ident; [ $($payload:ty => $kind:literal),* $(,)? ] ),+ $(,)?) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub enum Feature { $( $feature ),+ }

        impl Feature {
            pub const GROUP: &'static str = $group;
            pub const ALL: &'static [Self] = &[$(Self::$feature),+];

            pub const fn member(self) -> &'static str {
                match self { $(Self::$feature => stringify!($member),)+ }
            }

            pub const fn key(self) -> &'static str {
                match self { $(Self::$feature => concat!($group, "/", stringify!($member)),)+ }
            }

            pub fn contract(self) -> &'static $crate::FeatureContract {
                match self { $( Self::$feature => {
                    static CONTRACT: std::sync::LazyLock<$crate::FeatureContract> = std::sync::LazyLock::new(|| $crate::FeatureContract {
                        declaration: &declarations().$member,
                        payloads: vec![$($crate::PayloadContract::of::<$payload>()),*],
                    });
                    &CONTRACT
                }),+ }
            }
        }

        $($( impl $crate::WireTypeKey for $payload {
            fn wire_key() -> String { $kind.into() }
        } )*)+
    };
}

/// Declare one syntax plugin per feature for catalogs with a one-to-one mapping.
#[macro_export]
macro_rules! define_plugin_declarations {
    ($group:literal; $( $feature:ident => $member:ident; [ $($payload:ty => $kind:literal),* $(,)? ] ),+ $(,)?) => {
        pub struct PluginDeclarations {
            $(pub $member: $crate::PluginDeclaration,)+
        }

        impl PluginDeclarations {
            pub fn syntax_exports(&self) -> impl Iterator<Item = &$crate::PluginDeclaration> {
                [$(&self.$member,)+].into_iter()
            }
        }

        pub fn declarations() -> &'static PluginDeclarations {
            static PLUGINS: std::sync::LazyLock<PluginDeclarations> = std::sync::LazyLock::new(|| {
                let group = $crate::PluginDeclaration::group($group);

                PluginDeclarations {
                    $($member: group.plugin(stringify!($member)),)+
                }
            });

            &PLUGINS
        }
    };
}
