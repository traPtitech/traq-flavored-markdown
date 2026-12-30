package jp.traq.markdown.core.grammar

import jp.traq.markdown.core.utf8ByteLength

/** Stable plugin name and optional syntax variant, shared by profiles and plugin declarations. */
data class Plugin(
    val name: String,
    val variant: String? = null,
) {
    init {
        require(name.isNotEmpty()) { "Expected a plugin key" }
        require(variant == null || variant.isNotEmpty()) { "Expected a variant key" }

        name.utf8ByteLength("$.plugin")
        variant?.utf8ByteLength("$.variant")
    }
}
