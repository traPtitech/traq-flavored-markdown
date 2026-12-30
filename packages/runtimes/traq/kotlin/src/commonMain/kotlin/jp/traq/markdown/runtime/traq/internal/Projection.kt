package jp.traq.markdown.runtime.traq.internal

import jp.traq.markdown.core.SourceText
import jp.traq.markdown.plugins.traq.ReferenceKind
import jp.traq.markdown.profile.traq.ReferenceEmbeddingPrefix
import jp.traq.markdown.profile.traq.ReferenceEmbeddingTarget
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

    val targets =
        wire.targets.map { target ->
            val prefixes =
                target.prefixes.map { prefix ->
                    val span = checkedSpan(target.start, prefix.end)
                    check(prefix.count in 1L..Int.MAX_VALUE) { "Invalid prefix count" }

                    ReferenceEmbeddingPrefix(span.end, prefix.count.toInt(), prefix.name, prefix.kinds.map { it.toReferenceKind() })
                }

            ReferenceEmbeddingTarget(target.start.toInt(), target.raw, prefixes)
        }

    return bindReferenceEmbedding(SourceText(source), targets)
}

private fun WireReferenceKind.toReferenceKind(): ReferenceKind =
    when (this) {
        WireReferenceKind.USER -> ReferenceKind.USER
        WireReferenceKind.GROUP -> ReferenceKind.GROUP
        WireReferenceKind.CHANNEL -> ReferenceKind.CHANNEL
    }
