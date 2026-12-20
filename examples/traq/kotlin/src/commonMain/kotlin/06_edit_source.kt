import jp.traq.markdown.core.SourceEdit
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.withParser
import jp.traq.markdown.runtime.traq.withPlainTextRenderer

fun editSource() {
    val (original, edited) =
        withParser(v1) {
            val document = parseInline("**Hello**")
            val text =
                document.children
                    .single()
                    .children
                    .single()
            val source = document.sourceText.replace(listOf(SourceEdit(text.span, "こんにちは")))
            document to parseInline(source)
        }

    withPlainTextRenderer {
        println("Original: ${render(original)}")
        println("Edited: ${render(edited)}")
    }
}
