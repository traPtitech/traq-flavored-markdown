package jp.traq.markdown.plugins.traq

import jp.traq.markdown.core.grammar.Plugin

object Syntax {
    val SPOILER = Plugin("traq/spoiler")
    val SPOILER_BANG = SPOILER.copy(variant = "bang")
    val REFERENCES = Plugin("traq/references")
    val STAMP = Plugin("traq/stamp")
    val SPACING = Plugin("traq/spacing")
}
