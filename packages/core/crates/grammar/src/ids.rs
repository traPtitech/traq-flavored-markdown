use serde::{Deserialize, Serialize};

macro_rules! identifier {
    ($name:ident) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
        #[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
        #[serde(transparent)]
        pub struct $name(
            #[cfg_attr(feature = "contracts", schemars(with = "u32"))] pub(crate) usize,
        );

        impl $name {
            pub fn index(self) -> usize {
                self.0
            }
        }
    };
}

identifier!(CatalogGroupIndex);
identifier!(CatalogPluginIndex);
identifier!(CatalogRuleIndex);
