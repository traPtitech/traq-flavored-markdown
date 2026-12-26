use crate::node_catalog::selected_node_catalogs;
use markdown_contract_export::{NodeExporter, NodeManifest, Result};

pub fn node_contracts() -> Result<NodeManifest> {
    let mut exporter = NodeExporter::default();

    macro_rules! register {
        ($group:literal; $($ty:ty => $kind:literal),+ $(,)?) => {
            $(exporter.register::<$ty>($group, $kind)?;)*
        };
    }

    selected_node_catalogs!(register);
    exporter.finish()
}
