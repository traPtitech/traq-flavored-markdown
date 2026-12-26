package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.Span
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.internal.created
import jp.traq.markdown.sdk.*
import kotlin.test.*

class SessionsTest {
    @Test
    fun supportsInlineReferenceOperationsAndClosesOnFailure() {
        lateinit var parser: Parser<Pair<ReferenceEmbeddingPlan, String>>
        val failure =
            assertFailsWith<IllegalStateException> {
                withRuntime { runtime ->
                    val output = combine(references.embeddingPlan, references.unembeddedSource, ::Pair)
                    parser = runtime.compile(v1).withOutput(output)
                    val (plan, source) = parser.parseInline("😀 @alice")
                    assertEquals(Span(5, 11), plan.candidates.first().span)
                    assertEquals("😀 @alice", source)
                    error("aborted")
                }
            }

        assertEquals("aborted", failure.message)
        assertFailsWith<IllegalStateException> { parser.parse("") }
    }

    @Test
    fun rejectsOversizedOptionsWhenCreatingProcessors() {
        val origin = Origin("a".repeat(capabilities.limits.inputBytes))

        fun rejectsRequest(block: () -> Unit) {
            val failure = assertFailsWith<MarkdownException> { block() }
            assertEquals(ErrorCode.RESOURCE_LIMIT, failure.error.code)
            assertEquals("origin_bytes", failure.error.resource)
            assertEquals(MAX_ORIGIN_BYTES, failure.error.limit)
            assertTrue(assertNotNull(failure.error.actual) > MAX_ORIGIN_BYTES)
        }

        withRuntime { runtime ->
            rejectsRequest { extractMessage(origin) }
            rejectsRequest { plainText(origin) }
        }
    }

    @Test
    fun creationErrorsKeepTheirDetails() =
        withRuntime { runtime ->
            val failure =
                assertFailsWith<MarkdownException> {
                    runtime.compile(Grammar.of(v1.order, Plugin("missing")))
                }

            assertEquals(ErrorCode.INVALID_GRAMMAR, failure.error.code)
            assertEquals("$.plugins[0]", failure.error.path)

            val origin = Origin("x".repeat(MAX_ORIGIN_BYTES.toInt() + 1))
            val error = assertFailsWith<MarkdownException> { plainText(origin) }
            assertEquals("origin_bytes", error.error.resource)
            assertEquals(MAX_ORIGIN_BYTES, error.error.limit)
            assertEquals(MAX_ORIGIN_BYTES + 1, error.error.actual)
        }

    @Test
    fun releasesNativePointersIfReadingOrBindingFails() {
        val released = mutableListOf<Int>()

        assertFailsWith<IllegalStateException> {
            created(1, { released.add(it) }, { error("copy failed") }) { _, _ -> fail("Unexpected bind") }
        }

        assertFailsWith<IllegalStateException> {
            created(2, { released.add(it) }, { """{"ok":null}""".encodeToByteArray() }) { _, _ -> error("bind failed") }
        }

        assertEquals(listOf(1, 2), released)
    }

    @Test
    fun closingTheRuntimeInvalidatesItsParsersAndProcessors() {
        val output = plainText()
        val runtime = createRuntime()
        val grammar = runtime.compile(v1)
        val parser = grammar.withOutput(output)
        val document = grammar.withOutput(ast).parse("**text**")
        val processor = runtime.prepare(output)
        runtime.close()

        assertFailsWith<IllegalStateException> { runtime.prepare(output) }
        assertFailsWith<IllegalStateException> { grammar.withOutput(output) }
        assertFailsWith<IllegalStateException> { parser.parse("text") }
        assertFailsWith<IllegalStateException> { processor.process(document) }
        assertEquals("**text**", document.source)
    }

    @Test
    fun closingAParserKeepsItsSiblingsAndProcessorOpen() =
        withRuntime { runtime ->
            val output = plainText()
            val grammar = runtime.compile(v1)
            val parser = grammar.withOutput(output)
            val sibling = grammar.withOutput(ast)
            val processor = runtime.prepare(output)
            parser.close()
            parser.close()

            assertFailsWith<IllegalStateException> { parser.parse("closed") }
            val document = sibling.parse("**open**")
            assertEquals("open", processor.process(document))
            grammar.close()

            assertFailsWith<IllegalStateException> { sibling.parse("") }
            assertEquals("open", processor.process(document))
        }

    @Test
    fun closingAProcessorKeepsTheParserAndOutputReusable() =
        withRuntime { runtime ->
            val output = combine(plainText(), extractMessage(), ::Pair)
            val grammar = runtime.compile(v1)
            val parser = grammar.withOutput(output)
            val document = grammar.withOutput(ast).parse("**hello**")
            val first = runtime.prepare(output)
            val expected = first.process(document)
            first.close()
            first.close()

            assertFailsWith<IllegalStateException> { first.process(document) }
            assertEquals(expected, parser.parse(document.source))
            runtime.prepare(output).use { next -> assertEquals(expected, next.process(document)) }
        }

    @Test
    fun outputsCanBePreparedInIndependentRuntimes() {
        val output = combine(plainText(), extractMessage(), ::Pair)
        val first = createRuntime()
        val second = createRuntime()
        val document = first.compile(v1).withOutput(ast).parse("**hello**")
        val local = first.prepare(output)
        val foreign = second.prepare(output)
        val expected = local.process(document)
        first.close()

        assertFailsWith<IllegalStateException> { local.process(document) }
        assertEquals(expected, foreign.process(document))
        second.close()
        assertFailsWith<IllegalStateException> { foreign.process(document) }
    }

    @Test
    fun processorsCloseWhenTheBlockFails() {
        lateinit var processor: Processor<String>
        val failure = IllegalArgumentException("aborted")
        val caught =
            assertFailsWith<IllegalArgumentException> {
                withRuntime { runtime ->
                    processor = runtime.prepare(plainText())
                    throw failure
                }
            }

        assertSame(failure, caught)
        val document = withRuntime { runtime -> runtime.compile(v1).withOutput(ast).parse("text") }
        assertFailsWith<IllegalStateException> { processor.process(document) }
    }
}
