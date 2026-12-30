//! Plugin-owned features and payload identities share one catalog.
#[macro_export]
macro_rules! feature_catalog {
    ($consumer:path $(, $argument:ident)*) => {
        $consumer! { $($argument;)*
            "extensions";
            Math => math; [
                $crate::InlineMath => "extensions.inline_math",
                $crate::BlockMath => "extensions.block_math",
            ],
            Table => table; [
                $crate::Table => "extensions.table",
                $crate::HeaderRow => "extensions.header_row",
                $crate::Row => "extensions.row",
                $crate::Cell => "extensions.cell",
            ],
            Mark => mark; [
                $crate::Mark => "extensions.mark",
            ],
            Strikethrough => strikethrough; [
                $crate::Strikethrough => "extensions.strikethrough",
            ],
            Linkify => linkify; [

            ],
        }
    };
}

#[macro_export]
macro_rules! node_catalog {
    ($consumer:ident) => {
        $crate::feature_catalog!($crate::__nodes_from_features, $consumer);
    };
}

feature_catalog!(markdown_definitions::define_feature_contracts);
feature_catalog!(markdown_definitions::define_plugin_declarations);
