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

    val text = SourceText(source)
    val candidates =
        buildList {
            for (target in wire.targets) {
                check(target.prefixes.isNotEmpty()) { "Missing reference prefixes" }
                var previousEnd: Int? = null

                for (prefix in target.prefixes) {
                    val span = checkedSpan(target.start, prefix.end)
                    val limit = previousEnd
                    check(prefix.kinds.isNotEmpty() && (limit == null || span.end < limit)) { "Invalid reference prefix" }

                    val raw = if (limit == null) target.raw else text.slice(span)

                    for (kind in prefix.kinds) {
                        add(ReferenceEmbeddingCandidate(span, kind.toReferenceKind(), prefix.name, raw))
                    }

                    previousEnd = span.end
                }
            }
        }

    return bindReferenceEmbedding(text, candidates)
}

private fun WireReferenceKind.toReferenceKind(): ReferenceKind =
    when (this) {
        WireReferenceKind.USER -> ReferenceKind.USER
        WireReferenceKind.GROUP -> ReferenceKind.GROUP
        WireReferenceKind.CHANNEL -> ReferenceKind.CHANNEL
    }
