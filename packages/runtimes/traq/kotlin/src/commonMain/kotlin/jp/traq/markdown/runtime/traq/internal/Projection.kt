package jp.traq.markdown.runtime.traq.internal

import jp.traq.markdown.core.SourceText
import jp.traq.markdown.plugins.traq.ReferenceKind
import jp.traq.markdown.profile.traq.bindReferenceEmbedding
import jp.traq.markdown.runtime.traq.*
import jp.traq.markdown.sdk.spi.checkedSpan
import kotlinx.serialization.json.*

internal sealed class Projection<T>(
    val kind: String,
) {
    abstract fun decode(
        value: JsonElement,
        source: String,
    ): T

    protected open fun options(): JsonElement? = null

    fun encode() =
        buildJsonObject {
            put("kind", kind)
            options()?.let { put("options", it) }
        }

    data class Extract(
        val options: MessageExtractorOptions,
    ) : Projection<MessageExtraction>("extract") {
        override fun options() = Json.encodeToJsonElement(options)

        override fun decode(
            value: JsonElement,
            source: String,
        ) = Json.decodeFromJsonElement<MessageExtraction>(value)
    }

    data class PlainText(
        val options: PlainTextRendererOptions,
    ) : Projection<String>("plainText") {
        override fun options() = Json.encodeToJsonElement(options)

        override fun decode(
            value: JsonElement,
            source: String,
        ) = Json.decodeFromJsonElement<String>(value)
    }

    data object PlanReferenceEmbedding : Projection<ReferenceEmbeddingPlan>("planReferenceEmbedding") {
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

    data object UnembedReferences : Projection<String>("unembedReferences") {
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
