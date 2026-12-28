//! The distribution selects whole plugin catalogs for both encoding and contract generation.
#![forbid(unsafe_code)]

#[cfg(any(feature = "codec", feature = "contracts"))]
macro_rules! selected_node_catalogs {
    ($consumer:ident) => {
        markdown_commonmark_contracts::node_catalog!($consumer);
        markdown_extensions_contracts::node_catalog!($consumer);
        markdown_traq_contracts::node_catalog!($consumer);
    };
}

#[cfg(feature = "codec")]
pub fn codec() -> &'static markdown_codec::Codec {
    use markdown_codec::Codec;
    use std::sync::LazyLock;

    static CODEC: LazyLock<Codec> = LazyLock::new(|| {
        let mut codec = Codec::default();

        macro_rules! register {
            ($group:literal; $($ty:ty => $kind:literal),+ $(,)?) => {
                $(
                    codec
                        .register::<$ty>()
                        .expect("unique node contract");
                )*
            };
        }

        selected_node_catalogs!(register);

        codec
    });

    &CODEC
}

#[cfg(feature = "contracts")]
pub fn contracts() -> markdown_contract_export::Result<markdown_contract_export::NodeManifest> {
    use markdown_contract_export::NodeExporter;

    let mut exporter = NodeExporter::default();

    macro_rules! register {
        ($group:literal; $($ty:ty => $kind:literal),+ $(,)?) => {
            $(exporter.register::<$ty>($group, $kind)?;)*
        };
    }

    selected_node_catalogs!(register);

    exporter.finish()
}
