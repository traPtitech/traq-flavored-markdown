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
            assertEquals("input_bytes", failure.error.resource)
            assertEquals(capabilities.limits.inputBytes.toLong(), failure.error.limit)
            assertTrue(assertNotNull(failure.error.actual) > capabilities.limits.inputBytes)
        }

        withRuntime { runtime ->
            rejectsRequest { runtime.createMessageExtractor(origin) }
            rejectsRequest { runtime.createPlainTextRenderer(origin) }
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
            val error = assertFailsWith<MarkdownException> { runtime.createPlainTextRenderer(origin) }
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
    fun closingTheRuntimeInvalidatesAllItsHandlesBeforeCheckingInput() {
        createRuntime().use { runtime ->
            val grammar = runtime.compile(v1)
            val parser = grammar.withOutput(ast)
            val syntax = grammar.withOutput(ast.withSyntax())
            val extractor = runtime.createMessageExtractor()
            val renderer = runtime.createPlainTextRenderer()
            val text = grammar.withOutput(renderer)
            val document = parser.parse("text")
            runtime.close()

            assertFailsWith<IllegalStateException> { runtime.compile(v1) }
            assertFailsWith<IllegalStateException> { runtime.createMessageExtractor() }
            assertFailsWith<IllegalStateException> { runtime.createPlainTextRenderer() }
            assertFailsWith<IllegalStateException> { grammar.withOutput(ast) }
            assertFailsWith<IllegalStateException> { parser.parse("") }
            assertFailsWith<IllegalStateException> { text.parse("") }
            assertFailsWith<IllegalStateException> { syntax.parse("") }
            assertFailsWith<IllegalStateException> { parser.parse("\uD800") }
            assertFailsWith<IllegalStateException> { syntax.parseInline("\uD800") }
            assertFailsWith<IllegalStateException> { extractor.extract(document) }
            assertFailsWith<IllegalStateException> { renderer.render(document) }
            assertEquals("text", document.source)
        }
    }

    @Test
    fun closingAParserKeepsSiblingsOpenUntilTheGrammarCloses() =
        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val renderer = runtime.createPlainTextRenderer()
            val parser = grammar.withOutput(renderer)
            val sibling = grammar.withOutput(ast)
            parser.close()
            parser.close()

            assertFailsWith<IllegalStateException> { parser.parse("closed") }
            val document = sibling.parse("**open**")
            assertEquals("open", grammar.withOutput(renderer).parse(document.source))
            grammar.close()

            assertFailsWith<IllegalStateException> { sibling.parse("") }
            assertFailsWith<IllegalStateException> { grammar.withOutput(ast) }
            assertEquals("open", renderer.render(document))
        }

    @Test
    fun closingProcessorsPreservesPreparedParsersAndRejectsNewPlans() {
        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val renderer = runtime.createPlainTextRenderer()
            val extractor = runtime.createMessageExtractor()
            val output = combine(renderer, extractor, ::Pair)
            val parser = grammar.withOutput(output)
            val source = "**hello**"
            val document = grammar.withOutput(ast).parse(source)
            val expected = renderer.render(document) to extractor.extract(document)
            renderer.close()
            extractor.close()

            assertEquals(expected, parser.parse(source))
            assertFailsWith<IllegalStateException> { grammar.withOutput(renderer) }
            assertFailsWith<IllegalStateException> { grammar.withOutput(extractor) }
            assertFailsWith<IllegalStateException> { grammar.withOutput(output) }
            assertFailsWith<IllegalStateException> { renderer.render(document) }
            assertFailsWith<IllegalStateException> { extractor.extract(document) }
        }
    }

    @Test
    fun processorsFromAnotherRuntimeCanConsumeDocumentsButCannotJoinTheGrammar() =
        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val local = runtime.createPlainTextRenderer()

            withRuntime { other ->
                val foreign = other.createMessageExtractor()
                val mixed = combine(local, foreign, ::Pair)
                assertFailsWith<IllegalArgumentException> { grammar.withOutput(mixed) }

                val document = grammar.withOutput(ast.withSyntax()).parse("**hello**")
                assertEquals(document.source, foreign.extract(document).messageMarkdown)
                assertEquals("hello", grammar.withOutput(local).parse(document.source))
            }
        }

    @Test
    fun consumersCloseWhenTheBlockFails() {
        lateinit var extractor: MessageExtractor
        lateinit var renderer: PlainTextRenderer
        val failure = IllegalArgumentException("aborted")
        val caught =
            assertFailsWith<IllegalArgumentException> {
                withRuntime { runtime ->
                    extractor = runtime.createMessageExtractor()
                    renderer = runtime.createPlainTextRenderer()
                    throw failure
                }
            }

        assertSame(failure, caught)
        val document = withRuntime { runtime -> runtime.compile(v1).withOutput(ast).parse("text") }
        assertFailsWith<IllegalStateException> { extractor.extract(document) }
        assertFailsWith<IllegalStateException> { renderer.render(document) }
    }
}
