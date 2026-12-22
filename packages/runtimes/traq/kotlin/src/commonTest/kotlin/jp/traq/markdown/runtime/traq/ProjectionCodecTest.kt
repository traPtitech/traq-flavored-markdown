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

internal fun decodeCandidates(
    candidates: String,
    source: String,
): ReferenceEmbeddingPlan {
    val bytes = resultsFrame("""[{"candidates":[$candidates]}]""")
    val frame = Native.binding.codec.decodeProjection(bytes, source, includeDocument = false, resultCount = 1)
    return decodeProtocol("reference candidates") {
        Projection.PlanReferenceEmbedding.decode(frame.results.single(), source)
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
            val info =
                MessageExtraction(emptyList(), emptyList(), source, References(emptyList(), emptyList(), emptyList(), emptyList()))
            resultsFrame("""[${Json.encodeToString(info)},${Json.encodeToString(source)}]""")
        }

        val session =
            preparedGrammar { options ->
                preparations++
                val request = Json.parseToJsonElement(options.decodeToString()).jsonObject
                assertFalse(request.getValue("ast").jsonPrimitive.boolean)
                assertFalse("source" in request)
                assertFalse(request["syntax"]?.jsonPrimitive?.boolean == true)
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
            val traq = TraqRuntime(runtime)
            val extractor = traq.createMessageExtractor()
            val text = traq.createPlainTextRenderer()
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
            val candidate = """{"start":0,"end":$end,"kind":"user","name":"bob","raw":"@bob"}"""
            assertFailsWith<ProtocolException> { decodeCandidates(candidate, "@ann") }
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
                val parser = grammar.withOutput(TraqRuntime(runtime).createPlainTextRenderer())
                assertFailsWith<ProtocolException> { parser.parse("hello") }
            }
        }
    }

    @Test
    fun syntaxRequestsRequireTheDocument() {
        assertFailsWith<IllegalArgumentException> {
            projectionOptions(includeDocument = false, includeSyntax = true, jobs = emptyList())
        }

        val request = projectionOptions(includeDocument = true, includeSyntax = true, jobs = emptyList())
        val fields = Json.parseToJsonElement(request.decodeToString()).jsonObject
        assertTrue(fields.getValue("ast").jsonPrimitive.boolean)
        assertTrue(fields.getValue("syntax").jsonPrimitive.boolean)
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
        val candidate = """{"start":1,"end":3,"kind":"user","name":"a","raw":"@a"}"""
        assertFailsWith<ProtocolException> { decodeCandidates(candidate, "日") }
    }

    @Test
    fun propagatesTransformFailuresWithoutRunningLaterStepsAndAllowsReuse() =
        withRuntime { runtime ->
            val failure = IllegalArgumentException("aborted")
            var laterCalls = 0
            val text =
                runtime.createPlainTextRenderer().map {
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
