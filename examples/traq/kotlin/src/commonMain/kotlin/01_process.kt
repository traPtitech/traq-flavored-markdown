import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.MessageExtraction
import jp.traq.markdown.runtime.traq.Origin
import jp.traq.markdown.runtime.traq.withRuntime
import jp.traq.markdown.sdk.combine

private data class Message(
    val text: String,
    val extraction: MessageExtraction,
)

fun process() =
    withRuntime { runtime ->
        val origin = Origin("https://q.example.test")
        val grammar = runtime.compile(v1)
        val renderer = runtime.createPlainTextRenderer(origin)
        val extractor = runtime.createMessageExtractor(origin)
        val parser = grammar.withOutput(combine(renderer, extractor, ::Message))
        val messages = listOf("**Hello**", "**Release notes**\n\n${origin.value}/files/00000000-0000-0000-0000-000000000001")

        for (source in messages) {
            val message = parser.parse(source)
            println("Attachments: ${message.extraction.attachments}")
            println("Plain text: ${message.text}")
        }
    }
