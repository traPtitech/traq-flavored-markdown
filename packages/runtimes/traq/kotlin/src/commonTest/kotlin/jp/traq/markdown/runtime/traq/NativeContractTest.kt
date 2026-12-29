package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.*
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.internal.*
import jp.traq.markdown.sdk.*
import kotlinx.serialization.json.*
import kotlin.test.*

class NativeContractTest {
    @Test
    fun reportsCapabilitiesAndRecoversFromLimits() {
        val metadata = capabilities
        assertEquals(CONTRACT_ID, Native.contract.contractId)
        assertTrue(metadata.catalog.plugins.isNotEmpty())
        val limit = metadata.limits.document.sourceBytes

        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val plain = grammar.withOutput(ast)
            val syntax = grammar.withOutput(ast.withSyntax())
            val text = grammar.withOutput(plainText())

            for (source in listOf("a".repeat(limit + 1), "日".repeat(limit / 3 + 1), "\u0000".repeat(200_000))) {
                val failures =
                    listOf(
                        assertFailsWith<MarkdownException> { plain.parse(source) },
                        assertFailsWith<MarkdownException> { syntax.parseInline(source) },
                        assertFailsWith<MarkdownException> { text.parse(source) },
                    )

                for (failure in failures) {
                    assertEquals(ErrorCode.RESOURCE_LIMIT, failure.error.code)
                    assertEquals("source_bytes", failure.error.resource)
                    assertEquals(limit.toLong(), failure.error.limit)
                    val actual = if (source.length <= limit) source.utf8ByteLength("$.source") else null
                    assertEquals(actual, failure.error.actual)
                }
            }

            assertTrue(plain.parse("").children.isEmpty())
            assertEquals("", syntax.parseInline("").source)
            assertEquals("", text.parse(""))
        }
    }

    @Test
    fun rejectsIncompatibleContracts() {
        fun reply(contract: NativeContract) = """{"ok":${Json.encodeToString(contract)}}""".encodeToByteArray()
        val limits =
            Native.contract.limits.copy(
                document =
                    Native.contract.limits.document
                        .copy(depth = documentLimits.depth + 1),
            )
        assertFailsWith<ProtocolException> { checkAbi(false) }
        assertFailsWith<ProtocolException> { decodeContract(reply(Native.contract.copy(contractId = "wrong"))) }
        assertFailsWith<ProtocolException> { decodeContract(reply(Native.contract.copy(limits = limits))) }
    }

    @Test
    fun invalidUnicodeHasTheSameErrorAcrossParseModes() =
        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val plain = grammar.withOutput(ast)
            val syntax = grammar.withOutput(ast.withSyntax())
            val text = grammar.withOutput(plainText())
            val bad = "\uD800"

            fun checkFailure(
                operation: String,
                path: String,
                action: () -> Unit,
            ) {
                val failure = assertFailsWith<MarkdownException> { action() }
                assertEquals(operation, failure.operation)
                assertEquals(ErrorCode.INVALID_UTF8, failure.error.code)
                assertEquals(path, failure.error.path)
                assertIs<ValidationError>(failure.cause)
            }

            checkFailure("parse", "$.source") { plain.parse(bad) }
            checkFailure("parseInline", "$.source") { syntax.parseInline(bad) }
            checkFailure("parse", "$.source") { text.parse(bad) }
            checkFailure("plainText", "$.origin") { plainText(Origin(bad)) }
            checkFailure("extractMessage", "$.origin") { extractMessage(Origin(bad)) }

            assertEquals("ok", plain.parse("ok").source)
        }
}
