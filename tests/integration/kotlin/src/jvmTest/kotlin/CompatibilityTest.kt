import jp.traq.markdown.core.Document
import jp.traq.markdown.core.Node
import jp.traq.markdown.core.SnapshotList
import jp.traq.markdown.core.SourceEdit
import jp.traq.markdown.core.SourceText
import jp.traq.markdown.core.Span
import jp.traq.markdown.core.ValidationError
import jp.traq.markdown.plugins.traq.Reference
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.EmbeddedKind
import jp.traq.markdown.runtime.traq.Origin
import jp.traq.markdown.runtime.traq.ReferenceKind
import jp.traq.markdown.runtime.traq.References
import jp.traq.markdown.runtime.traq.SpoilerPolicy
import jp.traq.markdown.runtime.traq.WhitespacePolicy
import jp.traq.markdown.runtime.traq.capabilities
import jp.traq.markdown.runtime.traq.extractMessage
import jp.traq.markdown.runtime.traq.mentionsUser
import jp.traq.markdown.runtime.traq.plainText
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

    private inline fun <reified T> MutableMap<String, JsonElement>.option(key: String): T? =
        remove(key)?.let { Json.decodeFromJsonElement<T?>(it) }

    @Test
    fun selectsOutputsWithoutRuntimeOptIn() {
        fun preview(parser: Parser<Pair<Document, String>>) = parser.parseInline("**hello**")

        val result =
            withRuntime { runtime ->
                val grammar = runtime.compile(v1)
                val output = combine(ast, plainText(), ::Pair)
                preview(grammar.withOutput(output))
            }

        assertEquals("**hello**", result.first.source)
        assertEquals("hello", result.second)

        val origin = Origin("https://q.example.test")
        val summary: Pair<String, List<String>> =
            withRuntime { runtime ->
                val grammar = runtime.compile(v1)
                val renderer = plainText(origin)
                val attachments = extractMessage(origin).map { it.attachments }
                grammar.withOutput(combine(renderer, attachments, ::Pair)).parse("**hello**")
            }

        assertEquals("hello" to emptyList<String>(), summary)

        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val renderer = plainText()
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
        assertIs<SyntaxMarker.Open>(syntax.markers.first())
        assertIs<SyntaxMarker.Definition>(document.detachedMarkers.first())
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
                val span = invalid.jsonObject.span()
                assertEquals(span, assertFailsWith<ValidationError> { source.slice(span) }.span)

                val error =
                    assertFailsWith<ValidationError> {
                        source.replace(listOf(SourceEdit(Span(0, 0), "prefix"), SourceEdit(span, "")))
                    }

                assertEquals(ValidationError.Code.INVALID_EDIT, error.code)
                assertEquals("$.edits[1].span", error.path)
                assertEquals(span, error.span)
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
        context: String,
    ) {
        val nodes = expected["children"]?.jsonArray.orEmpty()
        assertEquals(nodes.size, children.size, context)

        for ((index, child) in children.withIndex()) {
            val row = nodes[index].jsonObject
            val span = row.getValue("span").jsonObject
            val path = "$context.children[$index]"
            assertEquals(row.string("kind"), child.kind, path)
            assertEquals(Span(span.getValue("start").jsonPrimitive.int, span.getValue("end").jsonPrimitive.int), child.span, path)
            assertEquals(row.getValue("data"), child.payloadSnapshot(), "$path.data")
            checkTree(row, child.children, path)
        }
    }

    @Test
    fun blockAndInlineTrees() =
        withRuntime { runtime ->
            val parser = runtime.compile(v1).withOutput(ast)
            val inputs = cases("commonmark-0.31.2")
            val commonmark = cases("traq/traq-v1-commonmark")
            val extensions = cases("traq/traq-v1-extensions")
            assertEquals(652, inputs.size)
            assertEquals(inputs.size, commonmark.size)
            assertEquals(21, extensions.size)

            fun checkCase(
                name: String,
                source: String,
                case: JsonObject,
            ) {
                val expected = case.getValue("expected").jsonObject

                for (mode in listOf("block", "inline")) {
                    val tree =
                        expected
                            .getValue(mode)
                            .jsonObject
                            .getValue("Ok")
                            .jsonObject

                    assertEquals(source, tree.string("source"), "$name $mode input")

                    val document = if (mode == "block") parser.parse(source) else parser.parseInline(source)
                    assertEquals(source, document.source, "$name $mode source")
                    checkTree(tree, document.children, "$name $mode")
                }
            }

            for ((index, input) in inputs.withIndex()) {
                val case = commonmark[index]
                val number = input.getValue("example").jsonPrimitive.int
                assertEquals(index + 1, number)
                assertEquals(number, case.getValue("example").jsonPrimitive.int)
                checkCase("CommonMark $number", input.string("markdown"), case)
            }

            for (case in extensions) {
                checkCase(case.string("name"), case.string("source"), case)
            }
        }

    @Test
    fun mentionsCompareUuidIdentitiesInBothDirections() {
        val fixtures = cases("traq/reference-ids")
        assertTrue(fixtures.isNotEmpty())

        for (case in fixtures) {
            val id = case.string("id")
            val canonical = case.getValue("canonical").jsonPrimitive.contentOrNull
            val other = canonical ?: id

            for ((stored, query) in listOf(other to id, id to other)) {
                val refs =
                    References(
                        mentions = SnapshotList.of(stored),
                        groupMentions = SnapshotList.of(stored),
                        channelLinks = SnapshotList.of(),
                        embeddings = SnapshotList.of(),
                    )

                assertEquals(canonical != null, refs.mentionsUser(query), id)
                assertEquals(canonical != null, refs.mentionsUser("", listOf("invalid", query)), id)
            }
        }
    }

    @Test
    fun extractedReferencesDistinguishGroupsFromUsers() =
        withRuntime { runtime ->
            val parser = runtime.compile(v1).withOutput(extractMessage())
            val groupId = "ABCDEF01-1234-4567-8123-123456789ABC"
            val source = """!{"type":"group","raw":"@team","id":"$groupId"}"""
            val refs = parser.parseInline(source).references

            assertEquals(EmbeddedKind.GROUP, refs.embeddings.single().type)
            assertEquals(groupId, refs.embeddings.single().id)
            assertEquals(groupId.lowercase(), refs.groupMentions.single())
            assertTrue(refs.mentionsUser("00000000-0000-0000-0000-000000000003", setOf(groupId)))
            assertFalse(refs.mentionsUser(groupId))
        }

    @Test
    fun embedsReferencesFromSharedFixtures() =
        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val parser = grammar.withOutput(references.embeddingPlan)
            val restore = grammar.withOutput(references.unembeddedSource)
            val file = requireNotNull(javaClass.getResource("/traq/embedding.json"))
            val fixtures = Json.parseToJsonElement(file.readText()).jsonObject
            val identities =
                fixtures.getValue("identities").jsonObject.mapKeys { (kind, _) ->
                    ReferenceKind.valueOf(kind.uppercase())
                }
            val cases = fixtures.getValue("cases").jsonArray
            assertTrue(cases.isNotEmpty())

            for (case in cases) {
                val source = case.jsonObject.string("source")
                val expected = case.jsonObject.string("expected")
                val plan = parser.parse(source)
                val actual =
                    plan.apply { kind, name ->
                        identities
                            .getValue(kind)
                            .jsonObject[name]
                            ?.jsonPrimitive
                            ?.content
                    }

                assertEquals(expected, actual, source)
                assertEquals(source, restore.parse(actual), source)
            }
        }

    @Test
    fun plainTextOptionsMatchSharedFixtures() =
        withRuntime { runtime ->
            val grammar = runtime.compile(v1)

            val fixtures = cases("traq/plain-text-options")
            assertTrue(fixtures.isNotEmpty())

            for (case in fixtures) {
                val options = case.getValue("options").jsonObject.toMutableMap()

                val output =
                    plainText(
                        origin = Origin(options.option<String>("origin").orEmpty()),
                        whitespace = options.option<WhitespacePolicy>("whitespace") ?: WhitespacePolicy.COLLAPSE,
                        lineBreaks = options.option<WhitespacePolicy>("lineBreaks"),
                        spoilers = options.option<SpoilerPolicy>("spoilers") ?: SpoilerPolicy.MASK,
                        attachmentLabel = options.option<String>("attachmentLabel"),
                        citationLabel = options.option<String>("citationLabel"),
                    )

                assertEquals(emptySet(), options.keys)

                grammar.withOutput(output).use { parser ->
                    val source = case.string("source")
                    assertEquals(case.string("expected"), parser.parse(source), source)
                }
            }
        }

    @Test
    fun plainTextFromOwnedDocuments() =
        withRuntime { runtime ->
            val parser = runtime.compile(v1).withOutput(ast)
            val renderer = plainText(Origin("https://q.example.test"))
            val fixtures = cases("traq/processing-plain-text")
            assertEquals(787, fixtures.size)

            for (case in fixtures) {
                val document = parser.parse(case.string("source"))
                assertEquals(case.string("plainText"), runtime.prepare(renderer).process(document), case.string("name"))
            }
        }
}
