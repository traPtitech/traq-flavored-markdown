package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.*
import jp.traq.markdown.core.schema.*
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
    return decodeProjections(frame, listOf(Projection.PlanReferenceEmbedding), source).requireReferenceEmbeddingPlan()
}

class ProjectionCodecTest {
    @Test
    fun batchesSelectedOutputsOnceWithoutRequestingAnAst() {
        var calls = 0
        val unexpected: ParserCall = { _, _ -> error("Unexpected standalone parse") }
        val session =
            NativeParser(unexpected, unexpected, { bytes, mode ->
                calls++
                assertEquals(ParseMode.DOCUMENT, mode)
                val request = Json.parseToJsonElement(bytes.decodeToString()).jsonObject
                assertFalse(request.getValue("ast").jsonPrimitive.boolean)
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
                val info =
                    MessageExtraction(emptyList(), emptyList(), "hello", References(emptyList(), emptyList(), emptyList(), emptyList()))
                resultsFrame("""[${Json.encodeToString(info)},"hello"]""")
            }) {}
        val result =
            Native.binding.withParser(open = { session }) {
                parse("hello") {
                    extract()
                    plainText()
                    extract()
                    assertEquals(0, calls)
                }
            }
        assertEquals("hello", result.requireExtraction().messageMarkdown)
        assertEquals("hello", result.requirePlainText())
        assertSame(result.requireExtraction(), result.requireExtraction())
        assertEquals(1, calls)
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
        val unexpected: ParserCall = { _, _ -> error("Unexpected standalone parse") }

        for (reply in listOf(
            resultsFrame("[]"),
            resultsFrame("""["hello","extra"]"""),
            resultsFrame("""{"results":["hello"]}"""),
            resultsFrame("[{}]"),
            """{"ok":{"results":["hello"]}}""".encodeToByteArray(),
        )) {
            val call: ParserCall = { _, _ -> reply }
            Native.binding.withParser(open = { NativeParser(unexpected, unexpected, call) {} }) {
                assertFailsWith<ProtocolException> { parse("hello") { plainText() } }
            }
        }
    }

    @Test
    fun syntaxRequestsRequireTheDocument() {
        assertFailsWith<IllegalArgumentException> {
            encodeProjections("text", false, emptyList(), includeSyntax = true)
        }

        val request = encodeProjections("text", true, emptyList(), includeSyntax = true)
        val fields = Json.parseToJsonElement(request.decodeToString()).jsonObject
        assertTrue(fields.getValue("ast").jsonPrimitive.boolean)
        assertTrue(fields.getValue("syntax").jsonPrimitive.boolean)
        assertTrue(fields.getValue("jobs").jsonArray.isEmpty())
    }

    @Test
    fun measuresProjectionSourceBeforeJsonEscaping() {
        val limit = documentLimits.sourceBytes
        val source = "😀".repeat(limit / 4 - 1) + "é\nx"
        val jobs = listOf(Projection.UnembedReferences)

        val request = encodeProjections(source, false, jobs)
        val fields = Json.parseToJsonElement(request.decodeToString()).jsonObject
        assertEquals(source, fields.getValue("source").jsonPrimitive.content)

        val failure = assertFailsWith<MarkdownException> { encodeProjections(source + "x", false, jobs) }
        assertEquals("source_bytes", failure.error.resource)
    }

    @Test
    fun rejectsCandidateOffsetsInsideAMultibyteCharacter() {
        val candidate = """{"start":1,"end":3,"kind":"user","name":"a","raw":"@a"}"""
        assertFailsWith<ProtocolException> { decodeCandidates(candidate, "日") }
    }

    @Test
    fun failedSelectionSkipsTheBackendAndKeepsTheParserUsable() {
        var calls = 0
        val unexpected: ParserCall = { _, _ -> error("Unexpected standalone parse") }
        val backend =
            NativeParser(unexpected, unexpected, { _, mode ->
                assertEquals(ParseMode.INLINE, mode)
                calls++
                resultsFrame("""["one","two"]""")
            }) {}
        Native.binding.withParser(open = { backend }) {
            val failure = IllegalArgumentException("aborted")
            assertSame(
                failure,
                assertFailsWith<IllegalArgumentException> {
                    parseInline("source") {
                        plainText()
                        throw failure
                    }
                },
            )
            assertEquals(0, calls)
            val result =
                parseInline("source") {
                    plainText()
                    unembedReferences()
                    plainText()
                }
            assertEquals("one", result.requirePlainText())
            assertEquals("two", result.requireUnembeddedReferences())
            assertEquals(1, calls)
        }
    }
}
