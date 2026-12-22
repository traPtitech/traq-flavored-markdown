import jp.traq.markdown.core.SourceEdit
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.withRuntime
import jp.traq.markdown.sdk.ast

fun editSource() {
    val (original, edited) =
        withRuntime { runtime ->
            val parser = runtime.compile(v1).withOutput(ast)
            val document = parser.parseInline("**Hello**")
            val text =
                document.children
                    .single()
                    .children
                    .single()

            val source = document.sourceText.replace(listOf(SourceEdit(text.span, "こんにちは")))
            document to parser.parseInline(source)
        }

    withRuntime { runtime ->
        val renderer = runtime.createPlainTextRenderer()
        println("Original: ${renderer.render(original)}")
        println("Edited: ${renderer.render(edited)}")
    }
}
