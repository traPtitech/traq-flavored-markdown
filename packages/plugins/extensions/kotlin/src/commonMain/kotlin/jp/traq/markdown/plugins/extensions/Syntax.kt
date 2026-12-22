package jp.traq.markdown.plugins.extensions

import jp.traq.markdown.core.grammar.Plugin

object Syntax {
    val MATH = Plugin("extensions/math")
    val MARK = Plugin("extensions/mark")
    val STRIKETHROUGH = Plugin("extensions/strikethrough")
    val TABLE = Plugin("extensions/table")
    val LINKIFY = Plugin("extensions/linkify")
}
