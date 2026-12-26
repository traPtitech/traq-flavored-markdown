import jp.traq.markdown.plugins.commonmark.Syntax.EMPHASIS
import jp.traq.markdown.plugins.extensions.Syntax.MATH
import jp.traq.markdown.plugins.traq.SpoilerDelimiter
import jp.traq.markdown.plugins.traq.SpoilerOptions
import jp.traq.markdown.plugins.traq.Syntax
import jp.traq.markdown.profile.traq.minimal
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

        val spoiler = Syntax.spoiler(SpoilerOptions(delimiter = SpoilerDelimiter.BANG))
        val standard = parseInline(v1, "\$x^2\$")
        val withoutMath = parseInline(v1.without(MATH), "\$x^2\$")
        val withMath = parseInline(minimal.with(MATH), "\$x^2\$")
        val withEmphasis = parseInline(minimal.with(EMPHASIS), "**hello**")
        val withSpoilers = parseInline(minimal.with(spoiler), "!!secret!!")

        println("traQ v1: ${standard.children.first().kind}")
        println("traQ v1 without math: ${withoutMath.children.first().kind}")
        println("Core with math: ${withMath.children.first().kind}")
        println("Core with emphasis: ${withEmphasis.children.first().kind}")
        println("Core with spoilers: ${withSpoilers.children.first().kind}")
    }
