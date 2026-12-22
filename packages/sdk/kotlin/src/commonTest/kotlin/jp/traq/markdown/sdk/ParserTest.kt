package jp.traq.markdown.sdk

import kotlin.test.*

class ParserTest {
    @Test
    fun checksRuntimeInputBytesBeforeCallingTheBackend() {
        val exact = "😀".repeat(256)
        val over = exact + "a"
        val call: TestCall = { bytes, _ ->
            assertEquals(1024, bytes.size)
            emptyFrame()
        }

        testBinding.openRuntime().use { runtime ->
            val grammar = runtime.openGrammar { TestBackend(call) }
            val parser = grammar.withOutput(ast)
            val syntax = grammar.withOutput(ast.withSyntax())
            assertEquals(exact, parser.parse(exact).source)

            for (error in listOf(
                assertFailsWith<MarkdownException> { parser.parse(over) },
                assertFailsWith<MarkdownException> { parser.parseInline(over) },
                assertFailsWith<MarkdownException> { syntax.parse(over) },
                assertFailsWith<MarkdownException> { syntax.parseInline(over) },
                assertFailsWith<MarkdownException> { testBinding.encodeGrammar(Grammar.of("example/v1", Plugin(exact))) },
            )) {
                assertEquals(ErrorCode.RESOURCE_LIMIT, error.error.code)
                assertEquals("input_bytes", error.error.resource)
            }

            assertEquals(exact, parser.parseInline(exact).source)
        }
    }

    @Test
    fun checksTheOriginalReplyBeforeReadingDocumentFields() {
        val reply = """{"ok":{"source":"a","source":"b","children":[]}}"""
        val call: TestCall = { _, _ -> reply.encodeToByteArray() }
        testBinding.openRuntime().use { runtime ->
            val parser = runtime.openGrammar { TestBackend(call) }.withOutput(ast)
            assertFailsWith<ProtocolException> { parser.parse("b") }
        }
    }

    @Test
    fun onlyBackendProtocolFailuresInvalidateTheGrammar() {
        val failure = ProtocolException("host transform failed")
        val error = """{"error":{"code":"invalid_request","message":"rejected"}}""".encodeToByteArray()
        val backend =
            TestBackend(
                reply = { _, _ -> emptyFrame() },
                prepareParser = {
                    TestParser({ input, _ ->
                        when (input.decodeToString()) {
                            "reject" -> error
                            "broken" -> replyFrame(results = "[]")
                            else -> replyFrame(results = """["ok"]""")
                        }
                    })
                },
            )

        testBinding.openRuntime().use { runtime ->
            val grammar = runtime.openGrammar { backend }
            val sibling = grammar.withOutput(ast)
            val other = runtime.openGrammar { TestBackend({ _, _ -> emptyFrame() }) }.withOutput(ast)
            val parser = grammar.withOutput(testOutput)
            val transformed = grammar.withOutput(testOutput.map { throw failure })

            assertSame(failure, assertFailsWith<ProtocolException> { transformed.parse("ok") })
            assertEquals(ErrorCode.INVALID_REQUEST, assertFailsWith<MarkdownException> { parser.parse("reject") }.error.code)
            assertEquals("ok", parser.parse("ok"))
            assertEquals("alive", sibling.parse("alive").source)

            assertFailsWith<ProtocolException> { parser.parse("broken") }
            assertFailsWith<IllegalStateException> { parser.parse("ok") }
            assertFailsWith<IllegalStateException> { sibling.parse("closed") }
            assertFailsWith<IllegalStateException> { grammar.withOutput(ast) }
            assertEquals("alive", other.parse("alive").source)
        }
    }
}
