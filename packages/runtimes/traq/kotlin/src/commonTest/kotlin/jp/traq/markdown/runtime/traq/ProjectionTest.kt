package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.*
import jp.traq.markdown.core.schema.*
import jp.traq.markdown.plugins.commonmark.Text
import jp.traq.markdown.plugins.traq.ReferenceKind
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.internal.*
import jp.traq.markdown.sdk.*
import jp.traq.markdown.sdk.spi.*
import kotlinx.serialization.json.*
import kotlin.test.*

class ProjectionTest {
    @Test
    fun projectsSyntaxAndAnOrderedResultArrayInBothModes() =
        withParser(v1) {
            val source = "**強調**"
            val binding = Native.binding
            val text = Projection.PlainText(PlainTextRendererOptions())

            for (mode in ParseMode.entries) {
                for (jobs in listOf(emptyList(), listOf(text))) {
                    val request = encodeProjections(source, true, jobs, includeSyntax = true)
                    val bytes = binding.call(this, request) { backend, input -> backend.project(input, mode) }
                    val frame = binding.codec.decodeProjection(bytes, source, true, jobs.size, includeSyntax = true)
                    val syntax = assertNotNull(frame.syntax)
                    assertSame(frame.document, syntax.document)
                    val strong =
                        syntax.document
                            .walk()
                            .first { it.node.kind == "commonmark.strong" }
                            .node
                    assertNotNull(syntax.syntaxFor(strong))

                    if (jobs.isEmpty()) {
                        assertTrue(frame.results.isEmpty())
                    } else {
                        assertEquals("強調", decodeProjections(frame, jobs, source).requirePlainText())
                    }
                }
            }
        }

    @Test
    fun returnsCombinedValuesAfterClosingTheParser() {
        val origin = "https://q.example.test"
        val file = "00000000-0000-0000-0000-000000000001"
        val source = "**Notes**\n\n$origin/files/$file"
        val result =
            withParser(v1) {
                parse(source) {
                    plainText(Origin(origin))
                    extract(Origin(origin))
                    ast()
                }
            }
        assertEquals("Notes [添付ファイル]", result.requirePlainText())
        assertEquals(listOf(file), result.requireExtraction().attachments)
        assertEquals(source, result.requireDocument().source)
        assertSame(result.requireExtraction(), result.requireExtraction())
        assertSame(result.requireDocument(), result.requireDocument())
    }

    @Test
    fun requiredOutputsSurviveCloseAndReportMissingSelections() {
        val all =
            withParser(v1) {
                parseInline("") {
                    ast()
                    extract()
                    plainText()
                    planReferenceEmbedding()
                    unembedReferences()
                }
            }
        assertSame(all.requireDocument(), all.requireDocument())
        assertSame(all.requireExtraction(), all.requireExtraction())
        assertEquals("", all.requirePlainText())
        assertSame(all.requireReferenceEmbeddingPlan(), all.requireReferenceEmbeddingPlan())
        assertEquals("", all.requireUnembeddedReferences())

        val tree = withParser(v1) { parse("x") { ast() } }
        val text = withParser(v1) { parse("x") { plainText() } }

        fun missing(
            selection: String,
            read: () -> Any,
        ) {
            val error = assertFailsWith<IllegalStateException> { read() }
            assertContains(assertNotNull(error.message), selection)
        }

        missing("ast()", text::requireDocument)
        missing("extract()", tree::requireExtraction)
        missing("plainText()", tree::requirePlainText)
        missing("planReferenceEmbedding()", tree::requireReferenceEmbeddingPlan)
        missing("unembedReferences()", tree::requireUnembeddedReferences)
    }

    @Test
    fun selectsOnlyRequestedResultsAndRejectsAmbiguousOptions() =
        withParser(v1) {
            val text = parse("**one**") { plainText() }
            assertEquals("one", text.requirePlainText())
            assertFailsWith<IllegalStateException> { text.requireExtraction() }
            assertFailsWith<IllegalStateException> { text.requireDocument() }
            assertFailsWith<IllegalStateException> { text.requireReferenceEmbeddingPlan() }
            assertFailsWith<IllegalStateException> { text.requireUnembeddedReferences() }
            val tree = parse("two") { ast() }
            assertEquals("two", tree.requireDocument().source)
            val inline = parseInline("two") { ast() }.requireDocument()
            assertIs<Text>(inline.children.single().payload)
            assertFailsWith<IllegalStateException> { tree.requirePlainText() }
            assertFailsWith<IllegalArgumentException> { parse("empty") {} }
            assertFailsWith<IllegalArgumentException> {
                parse("conflict") {
                    plainText()
                    plainText(whitespace = WhitespacePolicy.PRESERVE)
                }
            }
            assertFailsWith<IllegalArgumentException> {
                parse("conflict") {
                    extract(Origin("https://one.test"))
                    extract(Origin("https://two.test"))
                }
            }
            val next = parse("three") { extract() }
            assertEquals("three", next.requireExtraction().messageMarkdown)
            assertEquals("one", text.requirePlainText())
        }

    @Test
    fun sharesConsumerOptionsAcrossDocumentsAndProjections() =
        withParser(v1) {
            val origin = "https://q.example.test"
            val file = "00000000-0000-0000-0000-000000000001"
            val source = "first\n\n$origin/files/$file"
            val document = parse(source)
            val text = withPlainTextRenderer(Origin(origin), WhitespacePolicy.PRESERVE) { render(document) }
            val info = withMessageExtractor(Origin(origin)) { extract(document) }
            assertContains(text, '\n')
            assertEquals(listOf(file), info.attachments)

            val result =
                parse(source) {
                    extract(Origin(origin))
                    plainText(Origin(origin), WhitespacePolicy.PRESERVE)
                }
            assertEquals(text, result.requirePlainText())
            assertEquals(info, result.requireExtraction())
        }

    @Test
    fun projectionsMatchIndependentConsumersAndPreserveJobOrder() =
        withParser(v1) {
            val id = "00000000-0000-0000-0000-000000000001"
            val file = "00000000-0000-0000-0000-000000000002"
            val origin = "https://q.example.test"
            val source = """**!{"type":"user","id":"$id","raw":"@alice"}** $origin/files/$file"""
            val result =
                parse(source) {
                    plainText(Origin(origin))
                    ast()
                    extract(Origin(origin))
                    planReferenceEmbedding()
                    unembedReferences()
                    plainText(Origin(origin))
                }
            assertEquals("@alice [添付ファイル]", result.requirePlainText())
            assertEquals(listOf(id), result.requireExtraction().references.mentions)
            assertEquals(listOf(file), result.requireExtraction().attachments)
            assertTrue(result.requireReferenceEmbeddingPlan().candidates.isEmpty())
            assertEquals("**@alice** $origin/files/$file", result.requireUnembeddedReferences())
            assertEquals(result.requireExtraction(), withMessageExtractor(Origin(origin)) { extract(result.requireDocument()) })
            assertEquals(result.requirePlainText(), withPlainTextRenderer(Origin(origin)) { render(result.requireDocument()) })
        }

    @Test
    fun projectsWithoutAstAndPlansAtByteOffsets() =
        withParser(v1) {
            val result = parseInline("😀 @alice") { planReferenceEmbedding() }
            val candidates = result.requireReferenceEmbeddingPlan().candidates
            assertEquals(listOf(ReferenceKind.USER, ReferenceKind.GROUP), candidates.map { it.kind })
            for (candidate in candidates) {
                assertEquals(Span(5, 11), candidate.span)
                assertEquals("@alice", candidate.raw)
            }
        }

    @Test
    fun rejectsInvalidOverlappingCandidatesWhileDecoding() {
        val valid = """{"start":0,"end":3,"kind":"user","name":"é","raw":"@é"}"""

        val invalidCandidates =
            listOf(
                valid.replace("@é", "@x"),
                valid.replace("\"end\":3", "\"end\":2"),
                valid.replace("\"end\":3", "\"end\":4"),
            )

        for (invalid in invalidCandidates) {
            assertFailsWith<ProtocolException> { decodeCandidates("$valid,$invalid", "@é") }
        }
    }

    @Test
    fun preservesSourceBytesAndEscapesResolvedIdentifiers() {
        val source = "\uFEFF@a\r\n\u0000"
        val candidate = """{"start":3,"end":5,"kind":"user","name":"a","raw":"@a"}"""
        val plan = decodeCandidates(candidate, source)

        val id = "a&b<c>\u2028\\u2029"
        val expected = "\uFEFF" + """!{"type":"user","raw":"@a","id":"a&b<c>${'\u2028'}\\u2029"}""" + "\r\n\u0000"

        assertEquals(expected, plan.apply { _, _ -> id })
    }

    @Test
    fun embeddingPlansKeepTheirOriginalSourceAndTryEachKindUntilOneResolves() {
        val source = "😀 @alice "
        val plan = withParser(v1) { parseInline(source) { planReferenceEmbedding() }.requireReferenceEmbeddingPlan() }
        val id = "00000000-0000-0000-0000-000000000001"
        val calls = mutableListOf<ReferenceKind>()

        assertEquals(source, plan.apply { _, _ -> null })

        val embedded =
            plan.apply { kind, name ->
                assertEquals("alice", name)
                calls.add(kind)
                id.takeIf { kind == ReferenceKind.GROUP }
            }

        assertEquals(listOf(ReferenceKind.USER, ReferenceKind.GROUP), calls)
        assertEquals("""😀 !{"type":"group","raw":"@alice","id":"$id"} """, embedded)
        assertEquals(source, withParser(v1) { parseInline(embedded) { unembedReferences() }.requireUnembeddedReferences() })

        calls.clear()
        plan.apply { kind, _ ->
            calls.add(kind)
            id
        }
        assertEquals(listOf(ReferenceKind.USER), calls)
    }

    @Test
    fun singleOutputsMatchBatchResultsForBothModes() =
        withParser(v1) {
            val source = "**Hi** @alice"
            val origin = "https://q.example.test"
            val outputs: ParseScope.() -> Unit = {
                plainText(Origin(origin), WhitespacePolicy.PRESERVE)
                extract(Origin(origin))
                planReferenceEmbedding()
                unembedReferences()
            }

            for (mode in ParseMode.entries) {
                val run: (ParseScope.() -> Unit) -> ParseResult = { select ->
                    when (mode) {
                        ParseMode.DOCUMENT -> parse(source, select)
                        ParseMode.INLINE -> parseInline(source, select)
                    }
                }
                val batch = run(outputs)
                assertEquals(batch.requirePlainText(), run { plainText(Origin(origin), WhitespacePolicy.PRESERVE) }.requirePlainText())
                assertEquals(batch.requireExtraction(), run { extract(Origin(origin)) }.requireExtraction())
                assertEquals(batch.requireReferenceEmbeddingPlan(), run { planReferenceEmbedding() }.requireReferenceEmbeddingPlan())
                assertEquals(batch.requireUnembeddedReferences(), run { unembedReferences() }.requireUnembeddedReferences())
            }
            assertEquals("", parse("") { plainText() }.requirePlainText())
        }
}
