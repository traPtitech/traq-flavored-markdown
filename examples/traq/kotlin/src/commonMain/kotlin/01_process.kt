import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.MessageExtraction
import jp.traq.markdown.runtime.traq.Origin
import jp.traq.markdown.runtime.traq.extractMessage
import jp.traq.markdown.runtime.traq.mentionsUser
import jp.traq.markdown.runtime.traq.plainText
import jp.traq.markdown.runtime.traq.withRuntime
import jp.traq.markdown.sdk.ast
import jp.traq.markdown.sdk.combine

private data class Message(
    val text: String,
    val extraction: MessageExtraction,
)

fun process() {
    val origin = Origin("https://q.example.test")
    val output = combine(plainText(origin), extractMessage(origin), ::Message)

    withRuntime { runtime ->
        val grammar = runtime.compile(v1)
        val parser = grammar.withOutput(output)
        val aliceId = "00000000-0000-0000-0000-000000000003"
        val groupId = "00000000-0000-0000-0000-000000000002"
        val team = """!{"type":"group","raw":"@team","id":"$groupId"}"""
        val messages = listOf("**Hello**", "**Release notes** $team\n\n${origin.value}/files/00000000-0000-0000-0000-000000000001")

        for (source in messages) {
            val message = parser.parse(source)
            println("Attachments: ${message.extraction.attachments}")
            println("Plain text: ${message.text}")
            println("Mentions Alice: ${message.extraction.references.mentionsUser(aliceId, setOf(groupId))}")
        }

        val document = grammar.withOutput(ast).parseInline("**Draft title**")
        val processor = runtime.prepare(output)
        println("From an existing document: ${processor.process(document).text}")
    }
}
