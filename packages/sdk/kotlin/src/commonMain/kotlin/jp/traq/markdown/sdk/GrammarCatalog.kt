package jp.traq.markdown.sdk

/** Keep the read-only runtime catalog independent of its caller's collections. */
internal fun GrammarCatalog.snapshot(): GrammarCatalog =
    GrammarCatalog(
        groups = buildList { addAll(groups) },
        orders = buildList { addAll(orders) },
        pluginExports =
            buildList {
                for (export in pluginExports) {
                    add(export.copy(variants = buildList { addAll(export.variants) }))
                }
            },
        plugins =
            buildList {
                for (plugin in plugins) add(plugin.copy(rules = buildList { addAll(plugin.rules) }))
            },
        rules = buildList { addAll(rules) },
    )
