import jp.traq.markdown.core.Document
import jp.traq.markdown.core.Node
import jp.traq.markdown.core.SourceEdit
import jp.traq.markdown.core.SourceText
import jp.traq.markdown.core.Span
import jp.traq.markdown.core.ValidationError
import jp.traq.markdown.plugins.traq.Reference
import jp.traq.markdown.plugins.traq.ReferenceKind
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.Origin
import jp.traq.markdown.runtime.traq.capabilities
import jp.traq.markdown.runtime.traq.references
import jp.traq.markdown.runtime.traq.withRuntime
import jp.traq.markdown.sdk.*
import kotlinx.serialization.json.*
import kotlin.test.*

class CompatibilityTest {
    private fun cases(name: String): List<JsonObject> {
        val file = requireNotNull(javaClass.getResource("/$name.json"))
        return Json.parseToJsonElement(file.readText()).jsonArray.map { it.jsonObject }
    }

    private fun JsonObject.string(key: String) = getValue(key).jsonPrimitive.content

    @Test
    fun selectsOutputsWithoutRuntimeOptIn() {
        fun preview(parser: Parser<Pair<Document, String>>) = parser.parseInline("**hello**")

        val result =
            withRuntime { runtime ->
                val grammar = runtime.compile(v1)
                val output = combine(ast, runtime.createPlainTextRenderer(), ::Pair)
                preview(grammar.withOutput(output))
            }

        assertEquals("**hello**", result.first.source)
        assertEquals("hello", result.second)

        val origin = Origin("https://q.example.test")
        val summary: Pair<String, List<String>> =
            withRuntime { runtime ->
                val grammar = runtime.compile(v1)
                val renderer = runtime.createPlainTextRenderer(origin)
                val attachments = runtime.createMessageExtractor(origin).map { it.attachments }
                grammar.withOutput(combine(renderer, attachments, ::Pair)).parse("**hello**")
            }

        assertEquals("hello" to emptyList<String>(), summary)

        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val renderer = runtime.createPlainTextRenderer()
            assertEquals("hello", grammar.withOutput(renderer).parse("**hello**"))

            val text = SourceText("😀 @alice")
            val parser = grammar.withOutput(combine(references.embeddingPlan, references.unembeddedSource, ::Pair))
            val (plan, unembedded) = parser.parseInline(text.text)
            assertEquals(text.text, unembedded)
            val candidate = plan.candidates.first()
            assertEquals("@alice", text.slice(candidate.span))
            val reference = Reference("00000000-0000-0000-0000-000000000001", candidate.name, candidate.kind)
            assertEquals(candidate.kind, reference.type)
        }
    }

    @Test
    fun navigatesSyntaxThroughThePublicApi() {
        val source = "**hello** ![alt][asset]\n\n[asset]: https://example.com/image.png"
        assertTrue(capabilities.catalog.plugins.isNotEmpty())
        assertTrue(capabilities.limits.document.sourceBytes >= source.length)
        val document =
            withRuntime { runtime ->
                runtime.compile(v1).withOutput(ast.withSyntax()).parse(source)
            }

        val paragraph = document.children.first()
        val strong = paragraph.children.first()
        assertSame(paragraph, document.parentOf(strong))
        assertSame(paragraph.children[1], document.nextSiblingOf(strong))
        val syntax = assertNotNull(document.syntaxFor(strong))
        assertEquals(SyntaxMarkerKind.OPEN, syntax.markers.first().kind)
        assertEquals(SyntaxMarkerKind.DEFINITION, document.detachedMarkers.first().kind)
    }

    @Test
    fun sourceSpans() {
        fun JsonObject.span() = Span(getValue("start").jsonPrimitive.int, getValue("end").jsonPrimitive.int)
        for (case in cases("source-spans")) {
            val source = SourceText(case.string("source"))
            for (slice in case.getValue("slices").jsonArray) {
                assertEquals(slice.jsonObject.string("text"), source.slice(slice.jsonObject.span()))
            }
            for (invalid in case.getValue("invalidSpans").jsonArray) {
                assertFailsWith<ValidationError> { source.slice(invalid.jsonObject.span()) }
            }
            val edits =
                case.getValue("edits").jsonArray.map {
                    SourceEdit(it.jsonObject.span(), it.jsonObject.string("text"))
                }
            assertEquals(case.string("expected"), source.replace(edits), case.string("name"))
        }
    }

    private fun checkTree(
        expected: JsonObject,
        children: List<Node>,
        source: String,
    ) {
        val nodes = expected["children"]?.jsonArray.orEmpty()
        assertEquals(nodes.size, children.size, source)
        for ((index, child) in children.withIndex()) {
            val row = nodes[index].jsonObject
            val span = row.getValue("span").jsonObject
            assertEquals(row.string("kind"), child.kind, source)
            assertEquals(Span(span.getValue("start").jsonPrimitive.int, span.getValue("end").jsonPrimitive.int), child.span, source)
            checkTree(row, child.children, source)
        }
    }

    @Test
    fun blockAndInlineTrees() =
        withRuntime { runtime ->
            val parser = runtime.compile(v1).withOutput(ast)
            val fixtures = cases("traq/traq-v1-commonmark") + cases("traq/traq-v1-extensions")
            assertEquals(673, fixtures.size)

            for (case in fixtures) {
                val expected = case.getValue("expected").jsonObject
                for (mode in listOf("block", "inline")) {
                    val tree =
                        expected
                            .getValue(mode)
                            .jsonObject
                            .getValue("Ok")
                            .jsonObject
                    val source = tree.string("source")
                    val document = if (mode == "block") parser.parse(source) else parser.parseInline(source)
                    checkTree(tree, document.children, "$mode of $source")
                }
            }
        }

    @Test
    fun embedsReferencesFromSharedFixtures() =
        withRuntime { runtime ->
            val parser = runtime.compile(v1).withOutput(references.embeddingPlan)
            val identities =
                mapOf(
                    ReferenceKind.USER to
                        mapOf(
                            "a" to "dfdff0c9-5de0-46ee-9721-2525e8bb3d44",
                            "takashi_trap" to "dfdff0c9-5de0-46ee-9721-2525e8bb3d45",
                            "takashi_trape" to "dfdff0c9-5de0-46ee-9721-2525e8bb3d46",
                            "very_long_long_long_long_lo_name" to "dfdff0c9-5de0-46ee-9721-2525e8bb3d47",
                        ),
                    ReferenceKind.GROUP to
                        mapOf(
                            "okあok" to "dfabf0c9-5de0-46ee-9721-2525e8bb3d45",
                            "takashi_trapo" to "dfabf0c9-5de0-46ee-9721-2525e8bb3d46",
                            "a\"}" to "dfabf0c9-5de0-46ee-9721-2525e8bb3d45",
                        ),
                    ReferenceKind.CHANNEL to mapOf("a" to "ea452867-553b-4808-a14f-a47ee0009ee6"),
                )

            val file = requireNotNull(javaClass.getResource("/traq/embedding.json"))

            for (case in Json.parseToJsonElement(file.readText()).jsonArray) {
                val source = case.jsonArray[0].jsonPrimitive.content
                val expected = case.jsonArray[1].jsonPrimitive.content
                val plan = parser.parse(source)

                assertEquals(expected, plan.apply { kind, name -> identities.getValue(kind)[name] }, source)
            }
        }

    @Test
    fun plainTextFromOwnedDocuments() =
        withRuntime { runtime ->
            val parser = runtime.compile(v1).withOutput(ast)
            val renderer = runtime.createPlainTextRenderer(Origin("https://q.example.test"))
            val fixtures = cases("traq/processing-plain-text")
            assertEquals(787, fixtures.size)

            for (case in fixtures) {
                val document = parser.parse(case.string("source"))
                assertEquals(case.string("plainText"), renderer.render(document), case.string("name"))
            }
        }
}
