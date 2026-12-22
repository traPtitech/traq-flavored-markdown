package jp.traq.markdown.core.grammar

/** Stable plugin name and optional syntax variant, shared by profiles and plugin declarations. */
data class Plugin(
    val name: String,
    val variant: String? = null,
)
