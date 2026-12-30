//! Plugin-owned features and payload identities share one catalog.
#[macro_export]
macro_rules! feature_catalog {
    ($consumer:path $(, $argument:ident)*) => {
        $consumer! { $($argument;)*
            "traq";
            Stamp => stamp; [
                $crate::Stamp => "traq.stamp",
            ],
            References => references; [
                $crate::Reference => "traq.reference",
                $crate::Embedding => "traq.embedding",
            ],
            Spoiler => spoiler; [
                $crate::Spoiler => "traq.spoiler",
            ],
            Spacing => spacing; [
                $crate::BlankLine => "traq.blank_line",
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
