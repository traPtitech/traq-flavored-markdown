package jp.traq.markdown.plugins.traq

import jp.traq.markdown.core.grammar.Plugin

object Syntax {
    fun spoiler(options: SpoilerOptions = SpoilerOptions()): Plugin = Plugin("traq/spoiler", options.delimiter?.variant)

    val REFERENCES = Plugin("traq/references")
    val STAMP = Plugin("traq/stamp")
    val SPACING = Plugin("traq/spacing")
}
