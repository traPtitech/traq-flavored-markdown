package jp.traq.markdown.sdk.internal

import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.GrammarConfiguration
import jp.traq.markdown.sdk.PluginSelection
import jp.traq.markdown.sdk.spi.encodeUtf8
import kotlinx.serialization.json.Json

internal fun encodeConfiguration(grammar: Grammar): ByteArray {
    val configuration =
        GrammarConfiguration(
            order = grammar.order,
            plugins = grammar.plugins.map { PluginSelection(plugin = it.name, variant = it.variant) },
        )
    return encodeUtf8(Json.encodeToString(configuration), "$.configuration")
}
