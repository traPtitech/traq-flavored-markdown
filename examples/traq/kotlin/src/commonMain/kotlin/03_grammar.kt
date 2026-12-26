import jp.traq.markdown.plugins.commonmark.Syntax.CORE
import jp.traq.markdown.plugins.commonmark.Syntax.EMPHASIS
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

        fun parseInline(
            recipe: Grammar,
            source: String,
        ) = runtime.compile(recipe).use { grammar ->
            grammar.withOutput(ast).parseInline(source)
        }

        val core = grammarOf(CORE)
        val standard = parseInline(v1, "\$x^2\$")
        val withoutMath = parseInline(v1.without(MATH), "\$x^2\$")
        val withMath = parseInline(core.with(MATH), "\$x^2\$")
        val withEmphasis = parseInline(core.with(EMPHASIS), "**hello**")

        println("traQ v1: ${standard.children.first().kind}")
        println("traQ v1 without math: ${withoutMath.children.first().kind}")
        println("Core with math: ${withMath.children.first().kind}")
        println("Core with emphasis: ${withEmphasis.children.first().kind}")
    }
