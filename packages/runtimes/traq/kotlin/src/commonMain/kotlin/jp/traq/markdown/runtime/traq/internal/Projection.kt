package jp.traq.markdown.runtime.traq.internal

import jp.traq.markdown.core.SourceText
import jp.traq.markdown.plugins.traq.ReferenceKind
import jp.traq.markdown.profile.traq.bindReferenceEmbedding
import jp.traq.markdown.runtime.traq.*
import jp.traq.markdown.sdk.spi.checkedSpan
import kotlinx.serialization.json.*

internal fun DocumentProjection.encode(): JsonObject = Json.encodeToJsonElement<DocumentProjection>(this).jsonObject

internal fun decodeReferenceEmbedding(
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

private fun WireReferenceKind.toReferenceKind(): ReferenceKind =
    when (this) {
        WireReferenceKind.USER -> ReferenceKind.USER
        WireReferenceKind.GROUP -> ReferenceKind.GROUP
        WireReferenceKind.CHANNEL -> ReferenceKind.CHANNEL
    }
