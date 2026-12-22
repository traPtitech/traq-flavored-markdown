package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.Document
import jp.traq.markdown.sdk.MarkdownDsl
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

@MarkdownDsl
class MessageExtractor
    @PublishedApi
    internal constructor(
        private val consumer: DocumentConsumer,
    ) {
        fun extract(document: Document): MessageExtraction = decodeConsumer(consumer.consume(document))
    }

@MarkdownDsl
class PlainTextRenderer
    @PublishedApi
    internal constructor(
        private val consumer: DocumentConsumer,
    ) {
        fun render(document: Document): String = decodeConsumer(consumer.consume(document))
    }

typealias ReferenceEmbeddingPlan = jp.traq.markdown.profile.traq.ReferenceEmbeddingPlan
typealias ReferenceEmbeddingCandidate = jp.traq.markdown.profile.traq.ReferenceEmbeddingCandidate
