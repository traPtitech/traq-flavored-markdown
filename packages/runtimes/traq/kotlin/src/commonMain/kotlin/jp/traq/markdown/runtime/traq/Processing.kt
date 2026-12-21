package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.Document
import jp.traq.markdown.core.SourceEdit
import jp.traq.markdown.core.SourceText
import jp.traq.markdown.core.Span
import jp.traq.markdown.plugins.traq.ReferenceKind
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

/** A validated set of lookups bound to the original Markdown. */
class ReferenceEmbeddingPlan internal constructor(
    private val source: SourceText,
    candidates: List<ReferenceEmbeddingCandidate>,
) {
    val candidates = buildList { addAll(candidates) }

    init {
        for (candidate in this.candidates) {
            val span = candidate.span
            check(span.start < span.end && span in source && source.slice(span) == candidate.raw) {
                "Reference candidate does not match its source"
            }
        }
    }

    /** The first successful resolution consumes the corresponding source range. */
    fun apply(resolve: (ReferenceKind, String) -> String?): String {
        val edits = mutableListOf<SourceEdit>()
        var position = 0

        for (candidate in candidates) {
            if (candidate.span.start < position) continue

            val id = resolve(candidate.kind, candidate.name)
            if (id.isNullOrEmpty()) continue

            val reference =
                buildJsonObject {
                    put("type", candidate.kind.name.lowercase())
                    put("raw", candidate.raw)
                    put("id", id)
                }
            edits.add(SourceEdit(candidate.span, "!$reference"))
            position = candidate.span.end
        }

        return source.replace(edits)
    }

    override fun equals(other: Any?): Boolean =
        other is ReferenceEmbeddingPlan && source.text == other.source.text && candidates == other.candidates

    override fun hashCode(): Int = 31 * source.text.hashCode() + candidates.hashCode()
}

data class ReferenceEmbeddingCandidate(
    val span: Span,
    val kind: ReferenceKind,
    val name: String,
    val raw: String,
)
