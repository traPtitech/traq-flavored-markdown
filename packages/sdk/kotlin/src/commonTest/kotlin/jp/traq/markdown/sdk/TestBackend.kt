package jp.traq.markdown.sdk

import jp.traq.markdown.core.DocumentSchema
import jp.traq.markdown.sdk.spi.*
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.fail

internal val testBinding = RuntimeBinding(DocumentSchema(emptyMap()), JsonArray(emptyList()), 1024, 1024)

internal val testOutput = testBinding.output(JsonObject(emptyMap())) { value, _ -> value.jsonPrimitive.content }

internal typealias TestCall = (ByteArray, ParseMode) -> ByteArray

internal class TestBackend(
    private val reply: TestCall = { _, _ -> fail("Unexpected document parse") },
    private val prepareParser: (ByteArray) -> PreparedBackend = { fail("Unexpected preparation") },
    private val release: () -> Unit = {},
) : GrammarBackend {
    override fun parse(
        source: ByteArray,
        mode: ParseMode,
    ) = reply(source, mode)

    override fun parseWithSyntax(
        source: ByteArray,
        mode: ParseMode,
    ) = reply(source, mode)

    override fun prepare(options: ByteArray): PreparedBackend = prepareParser(options)

    override fun close() = release()
}

internal class TestParser(
    private val reply: TestCall,
    private val release: () -> Unit = {},
) : PreparedBackend {
    override fun parse(
        source: ByteArray,
        mode: ParseMode,
    ) = reply(source, mode)

    override fun close() = release()
}
