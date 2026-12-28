@file:OptIn(DocumentConstructionApi::class)

package jp.traq.markdown.sdk.spi

import jp.traq.markdown.core.*
import jp.traq.markdown.core.schema.*
import jp.traq.markdown.core.spi.DocumentConstructionApi
import jp.traq.markdown.core.spi.buildDocument
import jp.traq.markdown.sdk.*
import kotlinx.serialization.json.*
import kotlin.test.*

/** A host with its own schema and no platform library or traQ plugins. */
class RuntimeBindingTest {
    private data class Word(
        val value: String,
    ) : Payload

    private val schema =
        DocumentSchema(mapOf("word" to nodeDefinition<Word>("inline", Children.Leaf, record(Word::value, StringShape, ::Word))))
    private val shape = """{"object":[["value","string"]]}"""
    private val binding =
        RuntimeBinding(
            schema,
            Json.parseToJsonElement("""[["word",$shape]]""").jsonArray,
            1024,
            1024,
        )

    private fun document(text: String) =
        schema.buildDocument(SourceText(text)) {
            node("word", Span(0, text.encodeToByteArray().size), Word(text))
        }

    @Test
    fun processorPreservesIdentityRejectsMissingSyntaxAndClosesWithRuntime() {
        val runtime = binding.openRuntime()
        val source = document("hello")
        var calls = 0
        val host =
            ast.map {
                calls++
                it
            }

        val processor = runtime.prepare(host) { fail("Host-only output opened a backend") }

        assertSame(source, processor.process(source))
        assertEquals(1, calls)

        val syntax = runtime.prepare(combine(host, ast.withSyntax(), ::Pair)) { fail("Unexpected backend") }
        val failure = assertFailsWith<MarkdownException> { syntax.process(source) }
        assertEquals(ErrorCode.MISSING_SYNTAX, failure.error.code)
        assertEquals(1, calls)

        runtime.close()
        assertFailsWith<IllegalStateException> { processor.process(source) }
        assertFailsWith<IllegalStateException> { syntax.process(source) }
    }

    @Test
    fun hostOnlyProcessorDoesNotAllocateATransferFrameForItsOwnSchema() {
        val small = RuntimeBinding(schema, Json.parseToJsonElement("""[["word",$shape]]""").jsonArray, 8, 1024)
        val source = document("hello")

        small.openRuntime().use { runtime ->
            runtime.prepare(ast) { fail("Host-only output opened a backend") }.use { processor ->
                assertSame(source, processor.process(source))
            }
        }
    }

    @Test
    fun processorRunsHostCallbacksAfterReleasingItsBackend() {
        val runtime = binding.openRuntime()
        val source = document("hello")
        lateinit var processor: Processor<Document>
        var nested = false
        val output =
            ast.map {
                if (!nested) {
                    nested = true
                    assertSame(source, processor.process(source))
                }

                it
            }

        processor = runtime.prepare(output) { fail("Unexpected backend") }

        assertSame(source, processor.process(source))
        processor.close()
        assertFailsWith<IllegalStateException> { processor.process(source) }
        runtime.close()
    }

    @Test
    fun aFailedTransformStopsTheCallAndLeavesTheProcessorReusable() {
        val failure = IllegalArgumentException("rejected")
        var calls = 0
        var completed = 0
        val text =
            ast.map {
                calls++
                if (it.source == "bad") throw failure
                it.source
            }

        val output =
            combine(text, text) { first, second ->
                completed++
                first to second
            }

        binding.openRuntime().use { runtime ->
            val processor = runtime.prepare(output) { fail("Unexpected backend") }

            assertSame(failure, assertFails { processor.process(document("bad")) })
            assertEquals(0, completed)
            assertEquals("ok" to "ok", processor.process(document("ok")))
            assertEquals(1, completed)
            assertEquals(2, calls)
        }
    }

    @Test
    fun malformedReplyClosesOnlyTheAffectedProcessor() {
        val source = document("hello")
        val job = buildJsonObject { put("kind", "word") }
        val value = binding.output(job) { result, _ -> result.jsonPrimitive.int }
        val output = combine(value, value, ::Pair)
        var reads = 0
        var closes = 0

        fun backend(options: ByteArray): DocumentBackend {
            assertContentEquals(projectionOptions(listOf(job)), options)

            return object : DocumentBackend {
                override fun consume(document: ByteArray): ByteArray {
                    reads++
                    return replyFrame(results = if (reads == 1) "[]" else "[7]")
                }

                override fun close() {
                    closes++
                }
            }
        }

        binding.openRuntime().use { runtime ->
            val first = runtime.prepare(output, ::backend)
            val second = runtime.prepare(output, ::backend)

            assertFailsWith<ProtocolException> { first.process(source) }
            assertFailsWith<IllegalStateException> { first.process(source) }
            assertEquals(1, closes)
            assertEquals(7 to 7, second.process(source))
            assertEquals(2, reads)
        }

        assertEquals(2, closes)
    }

    @Test
    fun parserOnlyBackendOwnsOneScopeAndSupportsCustomPayloads() {
        var closes = 0
        val backend =
            object : GrammarBackend {
                override fun parse(
                    source: ByteArray,
                    mode: ParseMode,
                ): ByteArray {
                    assertEquals(ParseMode.INLINE, mode)
                    return binding.codec.encode(document(source.decodeToString()))
                }

                override fun parseWithSyntax(
                    source: ByteArray,
                    mode: ParseMode,
                ): ByteArray = fail("Unexpected syntax call")

                override fun close() {
                    closes++
                }
            }
        val parsed =
            binding.openRuntime().use { runtime ->
                runtime.openGrammar { backend }.withOutput(ast).parseInline("日本語")
            }
        assertEquals(1, closes)
        assertEquals(Word("日本語"), parsed.children.single().payload)
    }

    @Test
    fun preparesOneCustomJobForRepeatedOutputsAndPassesSourceSeparately() {
        val job = buildJsonObject { put("kind", "wordCount") }
        val output = binding.output(job) { value, source -> source to value.jsonPrimitive.int }
        var preparations = 0
        val modes = mutableListOf<ParseMode>()
        val parse: TestCall = { bytes, mode ->
            modes.add(mode)
            assertEquals("日本語\u0000", bytes.decodeToString())
            replyFrame(results = "[1]")
        }
        val backend =
            TestBackend(
                prepareParser = { options ->
                    preparations++
                    val request = decodeJson(options).jsonObject
                    assertFalse("source" in request)
                    assertEquals("omit", request.getValue("document").jsonPrimitive.content)
                    assertEquals(listOf(job), request.getValue("jobs").jsonArray.toList())
                    TestParser(parse)
                },
            )

        binding.openRuntime().use { runtime ->
            val parser = runtime.openGrammar { backend }.withOutput(combine(output, output, ::Pair))
            assertEquals(1, preparations)

            val (first, second) = parser.parse("日本語\u0000")
            assertEquals("日本語\u0000" to 1, first)
            assertSame(first, second)
            assertEquals(first, parser.parseInline("日本語\u0000").first)
            assertEquals(listOf(ParseMode.DOCUMENT, ParseMode.INLINE), modes)
            assertEquals(1, preparations)
        }
    }

    @Test
    fun reportsSourceBytesOnlyAfterMeasuringUtf8() {
        val limit = documentLimits.sourceBytes
        val measured = "é".repeat(limit / 2) + "x"
        val unknown = "é".repeat(limit + 1)

        for (source in listOf(measured, unknown)) {
            val checked = assertFailsWith<MarkdownException> { validateSource(source) }.error
            val encoded = assertFailsWith<MarkdownException> { encodeSource(source) }.error
            assertEquals(checked, encoded)
            assertEquals("source_bytes", checked.resource)
            assertEquals(limit.toLong(), checked.limit)
            assertEquals(if (source == measured) limit + 1L else null, checked.actual)
        }
    }

    @Test
    fun checksOptionsSourceAndReplySizeAtTheirOwnBoundaries() {
        val job = buildJsonObject { put("kind", "word") }
        val limit = projectionOptions(listOf(job), DocumentMode.OMIT).size
        val source = "x".repeat(limit)
        val valid = replyFrame(results = "[1]")
        val small = RuntimeBinding(DocumentSchema(emptyMap()), JsonArray(emptyList()), limit, valid.size)
        val output = small.output(job) { value, _ -> value.jsonPrimitive.int }
        var calls = 0
        var preparations = 0
        val parse: TestCall = { bytes, _ ->
            calls++
            assertEquals(limit, bytes.size)
            if (calls == 1) valid else replyFrame(results = "[10]")
        }
        val backend =
            TestBackend(
                prepareParser = {
                    preparations++
                    assertEquals(limit, it.size)
                    TestParser(parse)
                },
            )

        small.openRuntime().use { runtime ->
            val grammar = runtime.openGrammar { backend }
            val tooLarge = small.output(buildJsonObject { put("kind", "words") }) { _, _ -> Unit }
            val optionsError = assertFailsWith<MarkdownException> { grammar.withOutput(tooLarge) }
            assertEquals("withOutput", optionsError.operation)
            assertEquals("input_bytes", optionsError.error.resource)
            assertEquals(limit.toLong(), optionsError.error.limit)
            assertEquals(limit + 1L, optionsError.error.actual)
            assertEquals(0, preparations)

            val parser = grammar.withOutput(output)
            val sourceError = assertFailsWith<MarkdownException> { parser.parse(source + "x") }
            assertEquals("parse", sourceError.operation)
            assertEquals(ErrorCode.RESOURCE_LIMIT, sourceError.error.code)
            assertEquals("input_bytes", sourceError.error.resource)
            assertEquals(limit.toLong(), sourceError.error.limit)
            assertEquals(limit + 1L, sourceError.error.actual)
            assertEquals(0, calls)
            assertEquals(1, parser.parse(source))
            assertFailsWith<ProtocolException> { parser.parse(source) }
            assertEquals(2, calls)
        }
    }

    @Test
    fun consumerChecksReplySizeBeforeDecoding() {
        val original = document("a")
        var reply = ByteArray(1024)
        val backend =
            object : DocumentBackend {
                override fun consume(document: ByteArray) = reply

                override fun close() = Unit
            }

        binding.openRuntime().use { runtime ->
            val consumer = runtime.openConsumer { backend }
            assertSame(reply, consumer.consume(original))

            reply = ByteArray(1025)
            assertFailsWith<ProtocolException> { consumer.consume(original) { fail("Oversized reply reached decoder") } }
            assertFailsWith<IllegalStateException> { consumer.consume(original) }
        }
    }

    @Test
    fun aBrokenReplyOnlyClosesTheAffectedConsumer() {
        val original = document("a")
        var reply = """{"error":{"code":"invalid_request","message":"failed"}}""".encodeToByteArray()
        var closes = 0

        fun backend() =
            object : DocumentBackend {
                override fun consume(document: ByteArray): ByteArray = reply

                override fun close() {
                    closes++
                }
            }

        binding.openRuntime().use { runtime ->
            val consumer = runtime.openConsumer { backend() }
            val sibling = runtime.openConsumer { backend() }
            assertFailsWith<MarkdownException> { consumer.consume(original) { decodeReply(it) } }
            assertEquals(0, closes)

            reply = """{"ok":"word"}""".encodeToByteArray()
            assertEquals(JsonPrimitive("word"), consumer.consume(original) { decodeReply(it) })

            reply = """{"unexpected":true}""".encodeToByteArray()
            assertFailsWith<ProtocolException> { consumer.consume(original) { decodeReply(it) } }
            assertEquals(1, closes)
            assertFailsWith<IllegalStateException> { consumer.consume(original) }

            reply = """{"ok":null}""".encodeToByteArray()
            assertEquals(JsonNull, sibling.consume(original) { decodeReply(it) })
        }

        assertEquals(2, closes)
    }

    @Test
    fun validatesBindingAndConsumerOwnershipBeforePreparation() {
        val backend =
            object : DocumentBackend {
                override fun consume(document: ByteArray): ByteArray = fail("Unexpected standalone operation")

                override fun close() = Unit
            }
        val job = buildJsonObject { put("kind", "word") }

        binding.openRuntime().use { runtime ->
            val grammar = runtime.openGrammar { TestBackend() }
            assertFailsWith<IllegalArgumentException> { grammar.withOutput(testOutput) }

            binding.openRuntime().use { other ->
                val consumer = other.openConsumer { backend }
                val output = consumer.output(job) { value, _ -> value }
                assertFailsWith<IllegalArgumentException> { grammar.withOutput(output) }
            }

            val consumer = runtime.openConsumer { backend }
            val output = consumer.output(job) { value, _ -> value }
            consumer.close()
            assertFailsWith<IllegalStateException> { grammar.withOutput(output) }
        }
    }

    @Test
    fun consumerClosesAfterErrorsAndRejectsCallsOutsideScope() {
        val original = document("a")
        var closes = 0
        val backend =
            object : DocumentBackend {
                override fun consume(document: ByteArray): ByteArray {
                    assertContentEquals(binding.codec.encode(original), document)
                    return """{"error":{"code":"invalid_request","message":"failed"}}""".encodeToByteArray()
                }

                override fun close() {
                    closes++
                }
            }
        lateinit var escaped: DocumentConsumer
        assertFailsWith<MarkdownException> {
            binding.openRuntime().use { runtime ->
                escaped = runtime.openConsumer { backend }
                escaped.consume(original) { decodeReply(it) }
            }
        }
        assertEquals(1, closes)
        assertFailsWith<IllegalStateException> { escaped.consume(original) }
    }
}
