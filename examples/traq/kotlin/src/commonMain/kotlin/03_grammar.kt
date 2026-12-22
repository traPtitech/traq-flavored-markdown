import jp.traq.markdown.plugins.commonmark.Syntax.CORE
import jp.traq.markdown.plugins.extensions.Syntax.MATH
import jp.traq.markdown.profile.traq.grammarOf
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.capabilities
import jp.traq.markdown.runtime.traq.withRuntime
import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.ast

fun compareGrammars() =
    withRuntime { runtime ->
        val plugins = capabilities.catalog.pluginExports
        println("Available plugins: " + plugins.joinToString { "${it.group}/${it.member}" })

        val source = "\$x^2\$"

        fun parseInline(recipe: Grammar) =
            runtime.compile(recipe).use { grammar ->
                grammar.withOutput(ast).parseInline(source)
            }

        val standard = parseInline(v1)
        val withoutMath = parseInline(v1.without(MATH))
        val commonMark = parseInline(grammarOf(CORE, MATH))

        println("traQ v1: ${standard.children.first().kind}")
        println("traQ v1 without math: ${withoutMath.children.first().kind}")
        println("CommonMark with math: ${commonMark.children.first().kind}")
    }
