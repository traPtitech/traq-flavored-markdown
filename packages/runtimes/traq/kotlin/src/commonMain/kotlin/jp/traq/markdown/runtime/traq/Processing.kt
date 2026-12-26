package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.Document
import jp.traq.markdown.core.utf8ByteLength
import jp.traq.markdown.runtime.traq.internal.Native
import jp.traq.markdown.runtime.traq.internal.Projection
import jp.traq.markdown.sdk.ErrorCode
import jp.traq.markdown.sdk.MarkdownError
import jp.traq.markdown.sdk.MarkdownException
import jp.traq.markdown.sdk.Output
import jp.traq.markdown.sdk.spi.DocumentConsumer
import jp.traq.markdown.sdk.spi.decodeProtocol
import jp.traq.markdown.sdk.spi.decodeReply
import kotlinx.serialization.json.*
import kotlin.jvm.JvmInline

/** Link origin for extraction and rendering. An empty value uses the backend default. */
@JvmInline
value class Origin(
    val value: String,
)

private inline fun <reified T> decodeConsumer(bytes: ByteArray): T =
    decodeProtocol("traQ consumer reply") { Json.decodeFromJsonElement<T>(decodeReply(bytes)) }

private fun <T> DocumentConsumer.job(projection: Projection<T>): Output<T> = output(projection.encode(), projection::decode)

class MessageExtractor internal constructor(
    private val consumer: DocumentConsumer,
    options: MessageExtractorOptions,
) : Output<MessageExtraction>(consumer.job(Projection.Extract(options))),
    AutoCloseable {
    fun extract(document: Document): MessageExtraction = consumer.consume(document) { decodeConsumer(it) }

    override fun close() = consumer.close()
}

class PlainTextRenderer internal constructor(
    private val consumer: DocumentConsumer,
    options: PlainTextRendererOptions,
) : Output<String>(consumer.job(Projection.PlainText(options))),
    AutoCloseable {
    fun render(document: Document): String = consumer.consume(document) { decodeConsumer(it) }

    override fun close() = consumer.close()
}

typealias ReferenceEmbeddingPlan = jp.traq.markdown.profile.traq.ReferenceEmbeddingPlan
typealias ReferenceEmbeddingCandidate = jp.traq.markdown.profile.traq.ReferenceEmbeddingCandidate

private fun <T> Projection<T>.output(): Output<T> = Native.binding.output(encode(), ::decode)

private fun checkedOrigin(origin: Origin): String {
    val bytes = origin.value.utf8ByteLength("$.origin")

    if (bytes > MAX_ORIGIN_BYTES) {
        throw MarkdownException(
            MarkdownError(
                code = ErrorCode.RESOURCE_LIMIT,
                message = "Origin byte limit exceeded",
                resource = "origin_bytes",
                limit = MAX_ORIGIN_BYTES,
                actual = bytes,
            ),
        )
    }

    return origin.value
}

fun plainText(
    origin: Origin = Origin(""),
    whitespace: WhitespacePolicy = WhitespacePolicy.COLLAPSE,
): Output<String> = Projection.PlainText(PlainTextRendererOptions(checkedOrigin(origin), whitespace)).output()

fun extractMessage(origin: Origin = Origin("")): Output<MessageExtraction> =
    Projection.Extract(MessageExtractorOptions(checkedOrigin(origin))).output()

class ReferenceOutputs internal constructor() {
    val embeddingPlan: Output<ReferenceEmbeddingPlan> = Projection.PlanReferenceEmbedding.output()
    val unembeddedSource: Output<String> = Projection.UnembedReferences.output()
}

val references: ReferenceOutputs by lazy { ReferenceOutputs() }
