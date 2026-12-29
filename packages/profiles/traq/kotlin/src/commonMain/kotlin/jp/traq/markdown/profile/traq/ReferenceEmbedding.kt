package jp.traq.markdown.profile.traq

import jp.traq.markdown.core.SourceEdit
import jp.traq.markdown.core.SourceText
import jp.traq.markdown.core.Span
import jp.traq.markdown.plugins.traq.ReferenceKind
import jp.traq.markdown.sdk.spi.RuntimeImplementationApi
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.uuid.Uuid

@RuntimeImplementationApi
fun referenceId(raw: String): Uuid? {
    val id =
        if (raw.startsWith('{') && raw.endsWith('}')) {
            raw.substring(1, raw.lastIndex)
        } else {
            raw.removePrefix("urn:uuid:")
        }

    return Uuid.parseOrNull(id)
}

@RuntimeImplementationApi
fun bindReferenceEmbedding(
    source: SourceText,
    candidates: List<ReferenceEmbeddingCandidate>,
): ReferenceEmbeddingPlan = ReferenceEmbeddingPlan(source, candidates)

/** A validated set of lookups bound to the original Markdown. */
class ReferenceEmbeddingPlan internal constructor(
    private val source: SourceText,
    candidates: List<ReferenceEmbeddingCandidate>,
) {
    val candidates = buildList { addAll(candidates) }

    init {
        var previousStart = 0

        for (candidate in this.candidates) {
            val span = candidate.span
            check(span.start >= previousStart) { "Reference candidates are out of source order" }
            check(span.start < span.end && span in source && source.slice(span) == candidate.raw) {
                "Reference candidate does not match its source"
            }

            previousStart = span.start
        }
    }

    /** The first successful resolution consumes the corresponding source range. */
    @OptIn(RuntimeImplementationApi::class)
    fun apply(resolve: (ReferenceKind, String) -> String?): String {
        val edits = mutableListOf<SourceEdit>()
        var position = 0

        for (candidate in candidates) {
            if (candidate.span.start < position) continue

            val id = resolve(candidate.kind, candidate.name)
            if (id.isNullOrEmpty()) continue

            require(referenceId(id) != null) { "Reference resolver returned an invalid UUID" }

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
