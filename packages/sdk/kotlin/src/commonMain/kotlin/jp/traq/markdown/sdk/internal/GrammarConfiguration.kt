package jp.traq.markdown.sdk.internal

import jp.traq.markdown.core.SnapshotList
import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.GrammarConfiguration
import jp.traq.markdown.sdk.PluginSelection
import jp.traq.markdown.sdk.spi.encodeUtf8
import kotlinx.serialization.json.Json

internal fun encodeConfiguration(grammar: Grammar): ByteArray {
    val configuration =
        GrammarConfiguration(
            order = grammar.order,
            plugins =
                SnapshotList(grammar.plugins.size) { index ->
                    val plugin = grammar.plugins[index]
                    PluginSelection(plugin = plugin.name, variant = plugin.variant)
                },
        )
    return encodeUtf8(Json.encodeToString(configuration), "$.configuration")
}
