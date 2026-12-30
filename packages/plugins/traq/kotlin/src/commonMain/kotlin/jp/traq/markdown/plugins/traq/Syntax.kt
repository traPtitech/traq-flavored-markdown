// Generated from Rust syntax declarations. Do not edit.
package jp.traq.markdown.plugins.traq

import jp.traq.markdown.core.grammar.Plugin

enum class SpoilerDelimiter(
    internal val variant: String,
) {
    BANG("bang"),
}

data class SpoilerOptions(
    val delimiter: SpoilerDelimiter? = null,
)

object Syntax {
    val STAMP = Plugin("traq/stamp")
    val REFERENCES = Plugin("traq/references")
    val SPACING = Plugin("traq/spacing")

    fun spoiler(options: SpoilerOptions = SpoilerOptions()): Plugin = Plugin("traq/spoiler", options.delimiter?.variant)
}
