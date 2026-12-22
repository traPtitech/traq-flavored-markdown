import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.withRuntime
import jp.traq.markdown.sdk.ast

fun inspectSyntax() =
    withRuntime { runtime ->
        val grammar = runtime.compile(v1)
        val parser = grammar.withOutput(ast.withSyntax())
        val document = parser.parseInline("**こんにちは**")
        val strong = checkNotNull(document.syntaxFor(document.children.single()))

        for (span in strong.content) {
            println("Content: \"${document.slice(span)}\"")
        }

        for (marker in strong.markers) {
            for (span in marker.spans) {
                println("${marker.kind.name.lowercase()}: \"${document.slice(span)}\"")
            }
        }
    }
