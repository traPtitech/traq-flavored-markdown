package jp.traq.markdown.runtime.traq.internal

import jp.traq.markdown.core.SourceText
import jp.traq.markdown.plugins.traq.ReferenceKind
import jp.traq.markdown.profile.traq.bindReferenceEmbedding
import jp.traq.markdown.runtime.traq.*
import jp.traq.markdown.sdk.spi.checkedSpan
import kotlinx.serialization.json.*

internal sealed class Projection<T>(
    private val request: DocumentProjection,
) {
    abstract fun decode(
        value: JsonElement,
        source: String,
    ): T

    fun encode() = Json.encodeToJsonElement(request).jsonObject

    class Extract(
        options: MessageExtractorOptions,
    ) : Projection<MessageExtraction>(DocumentProjection.Extract(options)) {
        override fun decode(
            value: JsonElement,
            source: String,
        ) = Json.decodeFromJsonElement<MessageExtraction>(value)
    }

    class PlainText(
        options: PlainTextRendererOptions,
    ) : Projection<String>(DocumentProjection.PlainText(options)) {
        override fun decode(
            value: JsonElement,
            source: String,
        ) = Json.decodeFromJsonElement<String>(value)
    }

    data object PlanReferenceEmbedding : Projection<ReferenceEmbeddingPlan>(DocumentProjection.PlanReferenceEmbedding) {
        override fun decode(
            value: JsonElement,
            source: String,
        ): ReferenceEmbeddingPlan {
            val wire = Json.decodeFromJsonElement<WireReferenceEmbeddingPlan>(value)
            return bindReferenceEmbedding(
                SourceText(source),
                wire.candidates.map {
                    val span = checkedSpan(it.start, it.end)
                    ReferenceEmbeddingCandidate(span, it.kind.toReferenceKind(), it.name, it.raw)
                },
            )
        }
    }

    data object UnembedReferences : Projection<String>(DocumentProjection.UnembedReferences) {
        override fun decode(
            value: JsonElement,
            source: String,
        ) = Json.decodeFromJsonElement<String>(value)
    }
}

private fun WireReferenceKind.toReferenceKind(): ReferenceKind =
    when (this) {
        WireReferenceKind.USER -> ReferenceKind.USER
        WireReferenceKind.GROUP -> ReferenceKind.GROUP
        WireReferenceKind.CHANNEL -> ReferenceKind.CHANNEL
    }
