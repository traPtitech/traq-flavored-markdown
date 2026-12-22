import jp.traq.markdown.plugins.extensions.InlineMath
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.withRuntime
import jp.traq.markdown.sdk.ast

fun parse() =
    withRuntime { runtime ->
        val grammar = runtime.compile(v1)
        val parser = grammar.withOutput(ast)
        val document = parser.parse("# Hello\n\n:wave:")

        for (block in document.children) {
            println("${block.kind}: ${document.slice(block.span)}")
        }

        val inline = parser.parseInline("\$x^2\$")

        for (node in inline.children) {
            val math = node.payloadAs<InlineMath>() ?: continue
            println("Inline math TeX: ${math.tex}")
        }
    }
