package jp.traq.markdown.sdk.internal

import jp.traq.markdown.core.Span
import jp.traq.markdown.sdk.ErrorCode
import jp.traq.markdown.sdk.MarkdownException
import jp.traq.markdown.sdk.ProtocolException
import jp.traq.markdown.sdk.spi.decodeReply
import kotlinx.serialization.json.JsonNull
import kotlin.test.*

class BindingTest {
    private fun decodeFailure(detail: String) = decodeReply("""{"error":$detail}""".encodeToByteArray())

    @Test
    fun decodesStructuredEngineErrors() {
        val failure =
            assertFailsWith<MarkdownException> {
                decodeFailure(
                    """{
                        "code":"resource_limit","message":"too large","resource":"source_bytes","limit":0,"actual":4,
                        "path":"$.records[3].data","nodePath":[1,0],"span":{"start":1,"end":3}
                    }""",
                )
            }

        assertEquals(ErrorCode.RESOURCE_LIMIT, failure.error.code)
        assertEquals("source_bytes", failure.error.resource)
        assertEquals(0L, failure.error.limit)
        assertEquals(4L, failure.error.actual)
        assertEquals("$.records[3].data", failure.error.path)
        assertContentEquals(listOf(1L, 0L), failure.error.nodePath)
        assertEquals(Span(1, 3), failure.error.span)
        assertEquals("too large", failure.message)
    }

    @Test
    fun distinguishesZeroFromMissingMeasurements() {
        fun decode(suffix: String) =
            assertFailsWith<MarkdownException> {
                decodeFailure("""{"code":"resource_limit","message":"limit","resource":"nodes","limit":4294967295$suffix}""")
            }.error

        val missing = decode("")
        assertEquals(4294967295L, missing.limit)
        assertNull(missing.actual)
        assertNull(missing.nodePath)
        assertEquals(0L, decode(""","actual":0""").actual)
    }

    @Test
    fun rejectsMalformedLimitDiagnostics() {
        for (fields in listOf(
            """"resource":"nodes"""",
            """"limit":3""",
            """"resource":"","limit":3""",
            """"resource":"nodes","limit":null""",
            """"resource":"nodes","limit":-1""",
            """"resource":"nodes","limit":4294967296""",
            """"resource":"nodes","limit":3,"actual":-1""",
            """"resource":"nodes","limit":3,"nodePath":[-1]""",
            """"resource":"nodes","limit":3,"nodePath":[4294967296]""",
        )) {
            assertFailsWith<ProtocolException> {
                decodeFailure("""{"code":"resource_limit","message":"limit",$fields}""")
            }
        }
    }

    @Test
    fun preservesGrammarRuleAndEditErrorCodes() {
        for (code in listOf(ErrorCode.INVALID_GRAMMAR, ErrorCode.INVALID_RULE_OUTPUT, ErrorCode.INVALID_EDIT)) {
            val error =
                assertFailsWith<MarkdownException> {
                    decodeFailure("""{"code":"${code.name.lowercase()}","message":"invalid","nodePath":[0,2]}""")
                }.error

            assertEquals(code, error.code)
            assertContentEquals(listOf(0L, 2L), error.nodePath)
            assertNull(error.path)
        }
    }

    @Test
    fun repliesHaveExactlyOneOutcomeAndKeepTheCallersError() {
        val failure = IllegalArgumentException("rejected")

        fun reply(json: String) = decodeReply(json.encodeToByteArray()) { failure }
        assertEquals(JsonNull, reply("""{"ok":null}"""))
        assertSame(failure, assertFailsWith<IllegalArgumentException> { reply("""{"error":{}}""") })
        assertFailsWith<ProtocolException> { decodeReply("""{"error":{}}""".encodeToByteArray()) }
        for (input in listOf("[]", "{}", """{"other":null}""", """{"ok":0,"error":{}}""")) {
            assertFailsWith<ProtocolException> { reply(input) }
        }
    }
}
