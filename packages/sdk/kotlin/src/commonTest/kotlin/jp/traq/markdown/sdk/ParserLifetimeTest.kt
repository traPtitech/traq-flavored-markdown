package jp.traq.markdown.sdk

import jp.traq.markdown.core.Document
import jp.traq.markdown.sdk.spi.*
import kotlin.test.*

class ParserLifetimeTest {
    @Test
    fun configurationFailurePreventsOpeningTheBackend() {
        val oversized = Grammar.of("test/v1", Plugin("x".repeat(1024)))

        testBinding.openRuntime().use { runtime ->
            val failure =
                assertFailsWith<MarkdownException> {
                    runtime.openGrammar {
                        testBinding.encodeGrammar(oversized)
                        fail("Unexpected open")
                    }
                }
            assertEquals(ErrorCode.RESOURCE_LIMIT, failure.error.code)
            assertEquals("compile", failure.operation)
        }
    }

    @Test
    fun reusesOneConfiguredGrammarAcrossMessagesAndParseModes() {
        var opens = 0
        var closes = 0
        val grammar = Grammar.of("test/v1", Plugin("test/core"))
        val modes = mutableListOf<ParseMode>()
        val call: TestCall = { _, mode ->
            modes.add(mode)
            emptyFrame()
        }

        testBinding.openRuntime().use { runtime ->
            val compiled =
                runtime.openGrammar {
                    val configuration = testBinding.encodeGrammar(grammar)
                    assertContains(configuration.decodeToString(), "test/core")
                    opens++
                    TestBackend(call) { closes++ }
                }

            compiled.withOutput(ast).use { parser ->
                assertEquals("one", parser.parse("one").source)
                assertEquals("two", parser.parse("two").source)
            }

            assertEquals("three", compiled.withOutput(ast).parseInline("three").source)
            assertEquals(listOf(ParseMode.DOCUMENT, ParseMode.DOCUMENT, ParseMode.INLINE), modes)
            assertEquals(1, opens)
            assertEquals(0, closes)
        }

        assertEquals(1, closes)
    }

    @Test
    fun eachScopeReleasesOwnedHandlesExactlyOnceInChildFirstOrder() {
        val events = mutableListOf<String>()
        var preparations = 0
        val backend =
            TestBackend(
                prepareParser = {
                    val label = "parser ${++preparations}"
                    TestParser({ _, _ -> replyFrame(results = """["ok"]""") }) { events.add(label) }
                },
                release = { events.add("grammar") },
            )

        val runtime = testBinding.openRuntime()
        val grammar = runtime.openGrammar { backend }
        val first = grammar.withOutput(testOutput)
        val second = grammar.withOutput(testOutput)

        first.close()
        first.close()
        assertEquals(listOf("parser 1"), events)
        assertFailsWith<IllegalStateException> { first.parse("late") }
        assertEquals("ok", second.parseInline("ok"))

        grammar.close()
        assertEquals(listOf("parser 1", "parser 2", "grammar"), events)
        assertFailsWith<IllegalStateException> { second.parse("late") }
        assertFailsWith<IllegalStateException> { grammar.withOutput(ast) }

        val sibling = runtime.openGrammar { TestBackend(release = { events.add("sibling") }) }
        runtime.close()
        runtime.close()
        second.close()
        grammar.close()
        assertEquals(listOf("parser 1", "parser 2", "grammar", "sibling"), events)
        assertFailsWith<IllegalStateException> { sibling.withOutput(ast) }
        assertFailsWith<IllegalStateException> { runtime.openGrammar { fail("Unexpected open") } }
    }

    @Test
    fun closingRuntimeDuringTransformPreservesCurrentEvaluation() {
        testBinding.openRuntime().use { runtime ->
            val grammar = runtime.openGrammar { TestBackend({ _, _ -> emptyFrame() }) }
            val sibling = grammar.withOutput(ast)
            val output =
                ast
                    .map { document ->
                        runtime.close()
                        document.source
                    }.map { text -> "$text!" }

            val parser = grammar.withOutput(output)
            assertEquals("ok!", parser.parse("ok"))
            assertFailsWith<IllegalStateException> { parser.parse("again") }
            assertFailsWith<IllegalStateException> { sibling.parse("again") }
        }
    }

    @Test
    fun closingRuntimeDuringOpenReleasesTheUnregisteredGrammar() {
        val runtime = testBinding.openRuntime()
        val releaseFailure = IllegalArgumentException("release")
        var closes = 0

        val failure =
            assertFailsWith<IllegalStateException> {
                runtime.openGrammar {
                    runtime.close()
                    TestBackend(release = {
                        closes++
                        throw releaseFailure
                    })
                }
            }

        assertSame(releaseFailure, failure.suppressedExceptions.single())
        runtime.close()
        assertEquals(1, closes)
    }

    @Test
    fun closingRuntimeDuringOpenReleasesTheUnregisteredDocumentBackend() {
        fun verify(open: (RuntimeSession, () -> DocumentBackend) -> Unit) {
            val runtime = testBinding.openRuntime()
            var closes = 0

            assertFailsWith<IllegalStateException> {
                open(runtime) {
                    runtime.close()

                    object : DocumentBackend {
                        override fun consume(document: ByteArray): ByteArray = fail("Unexpected processing")

                        override fun close() {
                            closes++
                        }
                    }
                }
            }

            runtime.close()
            assertEquals(1, closes)
        }

        verify { runtime, open -> runtime.openConsumer(open) }
        verify { runtime, open -> runtime.prepare(testOutput) { open() } }
    }

    @Test
    fun closingGrammarDuringPreparationReleasesTheParserAndPreservesSiblingGrammars() {
        testBinding.openRuntime().use { runtime ->
            val sibling = runtime.openGrammar { TestBackend(reply = { _, _ -> emptyFrame() }) }
            var closes = 0
            lateinit var grammar: CompiledGrammar

            grammar =
                runtime.openGrammar {
                    TestBackend(
                        prepareParser = {
                            grammar.close()
                            TestParser({ _, _ -> fail("Unexpected parse") }) { closes++ }
                        },
                    )
                }

            assertFailsWith<IllegalStateException> { grammar.withOutput(testOutput) }
            grammar.close()
            assertEquals(1, closes)
            assertEquals("ok", sibling.withOutput(ast).parse("ok").source)
        }
    }

    @Test
    fun onlyProtocolErrorsDuringPreparationCloseTheGrammar() {
        val rejected = MarkdownException(MarkdownError(code = ErrorCode.INVALID_REQUEST, message = "invalid options"))
        val broken = ProtocolException("invalid prepare reply")
        var attempts = 0
        val backend =
            TestBackend(
                reply = { _, _ -> emptyFrame() },
                prepareParser = { throw if (attempts++ == 0) rejected else broken },
            )

        testBinding.openRuntime().use { runtime ->
            val grammar = runtime.openGrammar { backend }
            val sibling = grammar.withOutput(ast)
            val rejection = assertFailsWith<MarkdownException> { grammar.withOutput(testOutput) }
            assertEquals("withOutput", rejection.operation)
            assertSame(rejected, rejection.cause)
            assertEquals("ok", sibling.parse("ok").source)

            val failure = assertFailsWith<ProtocolException> { grammar.withOutput(testOutput) }
            assertEquals("withOutput", failure.operation)
            assertSame(broken, failure.cause)
            assertFailsWith<IllegalStateException> { grammar.withOutput(testOutput) }
            assertFailsWith<IllegalStateException> { sibling.parse("late") }
            assertEquals(2, attempts)
        }
    }

    @Test
    fun closingASiblingDuringShutdownReleasesEveryBackendOnce() {
        val runtime = testBinding.openRuntime()
        val events = mutableListOf<String>()
        lateinit var sibling: CompiledGrammar

        runtime.openGrammar {
            TestBackend(release = {
                events.add("first")
                sibling.close()
            })
        }

        sibling = runtime.openGrammar { TestBackend(release = { events.add("second") }) }
        val last = runtime.openGrammar { TestBackend(release = { events.add("last") }) }

        runtime.close()
        runtime.close()
        assertEquals(listOf("first", "second", "last"), events)
        assertFailsWith<IllegalStateException> { last.withOutput(ast) }
    }

    @Test
    fun failedReleaseDoesNotSkipOtherHandlesOrHideTheFirstFailure() {
        val parserError = IllegalArgumentException("parser")
        val grammarError = IllegalStateException("grammar")
        var siblingCloses = 0
        val backend =
            TestBackend(
                prepareParser = { TestParser({ _, _ -> fail("Unexpected parse") }) { throw parserError } },
                release = { throw grammarError },
            )
        val runtime = testBinding.openRuntime()
        runtime.openGrammar { backend }.withOutput(testOutput)
        runtime.openGrammar { TestBackend(release = { siblingCloses++ }) }

        val failure = assertFailsWith<IllegalArgumentException> { runtime.close() }
        assertSame(parserError, failure)
        assertSame(grammarError, failure.suppressedExceptions.single())
        runtime.close()
        assertEquals(1, siblingCloses)
    }

    @Test
    fun releasesOnNonLocalReturnAndFailure() {
        var releases = 0
        val open: () -> GrammarBackend = { TestBackend(release = { releases++ }) }

        fun escape(): Parser<Document> {
            testBinding.openRuntime().use { runtime -> return runtime.openGrammar(open).withOutput(ast) }
        }

        val escaped = escape()
        assertEquals(1, releases)
        assertFailsWith<IllegalStateException> { escaped.parse("") }

        val failure = IllegalArgumentException("aborted")
        val caught =
            assertFailsWith<IllegalArgumentException> {
                testBinding.openRuntime().use { runtime ->
                    runtime.openGrammar(open)
                    throw failure
                }
            }

        assertSame(failure, caught)
        assertEquals(2, releases)
    }
}
