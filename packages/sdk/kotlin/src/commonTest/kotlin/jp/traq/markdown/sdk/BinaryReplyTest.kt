package jp.traq.markdown.sdk

import jp.traq.markdown.sdk.internal.*
import kotlinx.serialization.json.JsonPrimitive
import kotlin.test.*

internal fun replyFrame(
    document: ByteArray = byteArrayOf(),
    syntax: ByteArray = byteArrayOf(),
    results: String = "",
): ByteArray {
    val data = results.encodeToByteArray()
    val header = ByteArray(Reply.SIZE)
    Reply.magic.write(header, REPLY_MAGIC)
    Reply.document.write(header, document.size)
    Reply.syntax.write(header, syntax.size)
    Reply.results.write(header, data.size)
    return header + document + syntax + data
}

class BinaryReplyTest {
    private val codec = testBinding.codec
    private val syntax = byteArrayOf(0)

    @Test
    fun distinguishesAbsentResultsFromAnEmptyArray() {
        val document = emptyFrame()
        val parsed = replyFrame(document, syntax)
        val projected = replyFrame(document, syntax, "[]")

        assertEquals("text", codec.decodeSyntax(parsed, "text").document.source)
        assertFailsWith<ProtocolException> { codec.decodeSyntax(projected, "text") }
        assertFailsWith<ProtocolException> { codec.decodeProjection(parsed, "text", true, 0, includeSyntax = true) }

        for (includeDocument in listOf(false, true)) {
            val bytes = if (includeDocument) document else byteArrayOf()
            val frame = codec.decodeProjection(replyFrame(bytes, results = "[]"), "text", includeDocument, 0)
            assertEquals(includeDocument, frame.document != null)
            assertNull(frame.syntax)
            assertTrue(frame.results.isEmpty())
        }
    }

    @Test
    fun ownsAllSectionsAndSharesTheDocumentWithItsSyntax() {
        val marker = byteArrayOf(1, 0, 1, 0, 3)
        val document = emptyFrame().also { Header.source.write(it, 3) } + "日".encodeToByteArray()
        val bytes = replyFrame(document, marker, """["日","😀"]""")
        val frame = codec.decodeProjection(bytes, "日", true, 2, includeSyntax = true)
        bytes.fill(0)

        val parsed = assertNotNull(frame.syntax)
        assertSame(parsed.document, frame.document)
        assertEquals(
            "日",
            parsed.document.slice(
                parsed.detachedMarkers
                    .single()
                    .spans
                    .single(),
            ),
        )
        assertEquals(JsonPrimitive("日"), frame.results[0])
        assertEquals(JsonPrimitive("😀"), frame.results[1])
    }

    @Test
    fun rejectsMissingOrUnexpectedSections() {
        val document = emptyFrame()
        val withResults = replyFrame(document, results = "[]")
        val withoutDocument = replyFrame(results = "[]")

        for (invalid in listOf(
            document,
            withResults,
            replyFrame(),
            replyFrame(syntax = syntax),
            replyFrame(document),
        )) {
            assertFailsWith<ProtocolException> { codec.decodeSyntax(invalid, "") }
        }

        for (invalid in listOf(
            document,
            replyFrame(document),
            replyFrame(document, syntax, "[]"),
            withoutDocument,
            """{"ok":{"results":[]}}""".encodeToByteArray(),
        )) {
            assertFailsWith<ProtocolException> { codec.decodeProjection(invalid, "", true, 0) }
        }

        assertFailsWith<ProtocolException> { codec.decodeProjection(withResults, "", false, 0) }
        assertFailsWith<ProtocolException> { codec.decodeProjection(withResults, "", true, 0, includeSyntax = true) }
        assertFailsWith<ProtocolException> { codec.decodeProjection(replyFrame(syntax = syntax, results = "[]"), "", false, 0) }
        assertFailsWith<IllegalArgumentException> { codec.decodeProjection(withoutDocument, "", false, 0, includeSyntax = true) }
    }

    @Test
    fun checksOuterAndInnerBoundsBeforeDecodingSections() {
        val document = emptyFrame()
        val valid = replyFrame(document, syntax, "[]")

        for (invalid in listOf(
            valid.copyOf(4),
            valid.copyOf(valid.size - 1),
            valid + 0.toByte(),
            valid.copyOf().also { Reply.magic.write(it, MAGIC) },
            valid.copyOf().also { Reply.document.write(it, -1) },
            valid.copyOf().also { Reply.syntax.write(it, -1) },
            valid.copyOf().also { Reply.results.write(it, -1) },
            valid.copyOf().also {
                Reply.document.write(it, Int.MAX_VALUE)
                Reply.syntax.write(it, Int.MAX_VALUE)
                Reply.results.write(it, valid.size - Reply.SIZE + 2)
            },
            replyFrame(document.copyOf(4), syntax, "[]"),
            replyFrame(document + 0.toByte(), syntax, "[]"),
            replyFrame(document.copyOf().also { Header.magic.write(it, REPLY_MAGIC) }, syntax, "[]"),
            replyFrame(document.copyOf().also { Header.source.write(it, 1) }, syntax, "[]"),
            replyFrame(document.copyOf().also { Header.source.write(it, 1) } + 97.toByte(), syntax, "[]"),
            replyFrame(document, byteArrayOf(0, 1), "[]"),
            replyFrame(document, syntax, " ".repeat(1024) + "[]"),
        )) {
            assertFailsWith<ProtocolException> { codec.decodeProjection(invalid, "", true, 0, includeSyntax = true) }
        }
    }

    @Test
    fun checksStrictJsonAndExactResultCount() {
        for (invalid in listOf("", "[]", "[1,2]", "null", "{}", """[{"a":1,"a":2}]""", "[1]x")) {
            assertFailsWith<ProtocolException> { codec.decodeProjection(replyFrame(results = invalid), "", false, 1) }
        }

        val malformed = replyFrame(results = """["x"]""")
        malformed[Reply.SIZE + 2] = -1
        assertFailsWith<ProtocolException> { codec.decodeProjection(malformed, "", false, 1) }
    }

    @Test
    fun preservesBackendErrorsOnlyAtTheTopLevel() {
        val error = """{"error":{"code":"invalid_request","message":"failed"}}""".encodeToByteArray()
        for (failure in listOf(
            assertFailsWith<MarkdownException> { codec.decode(error, "") },
            assertFailsWith<MarkdownException> { codec.decodeSyntax(error, "") },
            assertFailsWith<MarkdownException> { codec.decodeProjection(error, "", false, 1) },
        )) {
            assertEquals(ErrorCode.INVALID_REQUEST, failure.error.code)
        }

        assertFailsWith<ProtocolException> { codec.decodeSyntax(replyFrame(error, syntax), "") }
    }
}
