package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.*
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.internal.*
import jp.traq.markdown.sdk.*
import jp.traq.markdown.sdk.spi.*
import kotlinx.serialization.json.*
import kotlin.test.*

private fun resultsFrame(json: String): ByteArray {
    val results = json.encodeToByteArray()
    val header = ByteArray(16)
    "TFMR".encodeToByteArray().copyInto(header)
    repeat(4) { i -> header[12 + i] = (results.size ushr (8 * i)).toByte() }
    return header + results
}

internal fun decodeTargets(
    targets: String,
    source: String,
): ReferenceEmbeddingPlan {
    val bytes = resultsFrame("""[{"targets":[$targets]}]""")
    val frame = Native.binding.codec.decodeProjection(bytes, source, DocumentMode.OMIT, resultCount = 1)

    return decodeProtocol("reference candidates") {
        decodeReferenceEmbedding(frame.results.single(), source)
    }
}

class ProjectionCodecTest {
    private fun preparedGrammar(prepare: (ByteArray) -> ParserCall): NativeGrammar {
        val unexpected: ParserCall = { _, _ -> error("Unexpected standalone parse") }
        return NativeGrammar(unexpected, unexpected, { options -> NativeParser(prepare(options)) {} }) {}
    }

    @Test
    fun preparesOrderedJobsOnceAndPassesOnlyMarkdownToTheParser() {
        var preparations = 0
        var calls = 0
        val parse: ParserCall = { bytes, mode ->
            calls++
            val source = bytes.decodeToString()
            assertEquals(if (calls == 1) ParseMode.DOCUMENT else ParseMode.INLINE, mode)
            val references = References(SnapshotList.of(), SnapshotList.of(), SnapshotList.of(), SnapshotList.of())
            val info = MessageExtraction(SnapshotList.of(), SnapshotList.of(), source, references)

            resultsFrame("""[${Json.encodeToString(info)},${Json.encodeToString(source)}]""")
        }

        val session =
            preparedGrammar { options ->
                preparations++
                val request = Json.parseToJsonElement(options.decodeToString()).jsonObject
                assertEquals("omit", request.getValue("document").jsonPrimitive.content)
                assertFalse("source" in request)
                assertFalse("syntax" in request)
                val jobs = request.getValue("jobs").jsonArray
                assertEquals(
                    listOf("extract", "plainText"),
                    jobs.map {
                        it.jsonObject
                            .getValue("kind")
                            .jsonPrimitive.content
                    },
                )
                parse
            }

        Native.binding.openRuntime().use { runtime ->
            val grammar = runtime.openGrammar { session }
            val extractor = extractMessage()
            val text = plainText()
            val parser = grammar.withOutput(combine(combine(extractor, text, ::Pair), extractor, ::Pair))
            assertEquals(1, preparations)
            assertEquals(0, calls)

            val source = "😀\u0000\r\n"
            val (first, same) = parser.parse(source)
            assertEquals(source, first.first.messageMarkdown)
            assertEquals(source, first.second)
            assertSame(first.first, same)
            assertEquals("two", parser.parseInline("two").first.second)
            assertEquals(1, preparations)
            assertEquals(2, calls)
        }
    }

    @Test
    fun rejectsReferenceCandidatesWithMismatchedSourceOrEmptyRanges() {
        for (end in listOf(0, 4)) {
            val candidate = """{"start":0,"raw":"@bob","prefixes":[{"count":1,"end":$end,"name":"bob","kinds":["user"]}]}"""
            assertFailsWith<ProtocolException> { decodeTargets(candidate, "@ann") }
        }
    }

    @Test
    fun rejectsWrongResultCountsFormatsAndTypes() {
        for (reply in listOf(
            resultsFrame("[]"),
            resultsFrame("""["hello","extra"]"""),
            resultsFrame("""{"results":["hello"]}"""),
            resultsFrame("[{}]"),
            """{"ok":{"results":["hello"]}}""".encodeToByteArray(),
        )) {
            Native.binding.openRuntime().use { runtime ->
                val grammar = runtime.openGrammar { preparedGrammar { { _, _ -> reply } } }
                val parser = grammar.withOutput(plainText())
                assertFailsWith<ProtocolException> { parser.parse("hello") }
            }
        }
    }

    @Test
    fun syntaxRequestsUseOneDocumentMode() {
        val request = projectionOptions(emptyList(), DocumentMode.WITH_SYNTAX)
        val fields = Json.parseToJsonElement(request.decodeToString()).jsonObject
        assertEquals("withSyntax", fields.getValue("document").jsonPrimitive.content)
        assertTrue(fields.getValue("jobs").jsonArray.isEmpty())
    }

    @Test
    fun measuresRawMarkdownAtParseTimeAndReusesThePreparedParserAfterRejection() {
        val limit = documentLimits.sourceBytes
        val source = "😀".repeat(limit / 4 - 1) + "é\nx"
        var calls = 0
        val parse: ParserCall = { input, _ ->
            calls++
            assertContentEquals(source.encodeToByteArray(), input)
            resultsFrame("""["ok"]""")
        }

        Native.binding.openRuntime().use { runtime ->
            val grammar = runtime.openGrammar { preparedGrammar { parse } }
            val parser = grammar.withOutput(references.unembeddedSource)
            val failure = assertFailsWith<MarkdownException> { parser.parse(source + "x") }
            assertEquals("source_bytes", failure.error.resource)
            assertEquals(0, calls)
            assertEquals("ok", parser.parse(source))
            assertEquals(1, calls)
        }
    }

    @Test
    fun rejectsCandidateOffsetsInsideAMultibyteCharacter() {
        val candidate = """{"start":1,"raw":"@a","prefixes":[{"count":1,"end":3,"name":"a","kinds":["user"]}]}"""
        assertFailsWith<ProtocolException> { decodeTargets(candidate, "日") }
    }

    @Test
    fun propagatesTransformFailuresWithoutRunningLaterStepsAndAllowsReuse() =
        withRuntime { runtime ->
            val failure = IllegalArgumentException("aborted")
            var laterCalls = 0
            val text =
                plainText().map {
                    if (it == "map") throw failure
                    it
                }
            val next =
                references.unembeddedSource.map {
                    laterCalls++
                    it
                }
            val output =
                combine(text, next) { rendered, markdown ->
                    if (rendered == "combine") throw failure
                    rendered to markdown
                }
            val parser = runtime.compile(v1).withOutput(output)

            assertSame(failure, assertFailsWith<IllegalArgumentException> { parser.parseInline("map") })
            assertEquals(0, laterCalls)
            assertSame(failure, assertFailsWith<IllegalArgumentException> { parser.parse("combine") })
            assertEquals(1, laterCalls)
            assertEquals("three" to "**three**", parser.parseInline("**three**"))
            assertEquals(2, laterCalls)
        }
}
