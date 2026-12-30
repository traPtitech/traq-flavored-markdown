package jp.traq.markdown.profile.traq

import jp.traq.markdown.core.SourceEdit
import jp.traq.markdown.core.SourceText
import jp.traq.markdown.core.Span
import jp.traq.markdown.core.utf8ByteLength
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
data class ReferenceEmbeddingPrefix(
    val end: Int,
    val count: Int,
    val name: String,
    val kinds: List<ReferenceKind>,
)

@RuntimeImplementationApi
data class ReferenceEmbeddingTarget(
    val start: Int,
    val raw: String,
    val prefixes: List<ReferenceEmbeddingPrefix>,
)

@RuntimeImplementationApi
fun bindReferenceEmbedding(
    source: SourceText,
    targets: List<ReferenceEmbeddingTarget>,
): ReferenceEmbeddingPlan = ReferenceEmbeddingPlan(source, targets)

/** A validated set of lookups bound to the original Markdown. */
@OptIn(RuntimeImplementationApi::class)
class ReferenceEmbeddingPlan internal constructor(
    private val source: SourceText,
    targets: List<ReferenceEmbeddingTarget>,
) {
    private val targets = targets.map { target -> target.validated() }

    init {
        for (index in 1 until this.targets.size) {
            check(this.targets[index - 1].start <= this.targets[index].start) { "Reference targets are out of source order" }
        }
    }

    private fun ReferenceEmbeddingTarget.validated(): ReferenceEmbeddingTarget {
        val longest = prefixes.firstOrNull() ?: error("Missing reference prefixes")
        val span = Span(start, longest.end)
        check(span in source && source.slice(span) == raw) { "Reference target does not match its source" }

        var previousEnd: Int? = null
        val runs =
            prefixes.map { prefix ->
                val (end, count, name, kinds) = prefix
                val limit = previousEnd

                check(
                    count in 1..32 && end - start > count && source.isBoundary(end) &&
                        (limit == null || end < limit) && kinds.size in 1..2 && name.length >= count,
                ) { "Invalid reference prefix" }

                name.utf8ByteLength("$.name")

                for (offset in 1 until count) {
                    check(source.isBoundary(end - offset) && name[name.length - offset].code < 128) {
                        "Invalid reference prefix boundary"
                    }
                }

                previousEnd = end - count + 1
                prefix.copy(kinds = kinds.toList())
            }

        return copy(prefixes = runs)
    }

    private fun ReferenceEmbeddingTarget.candidates() =
        sequence {
            for ((end, count, name, kinds) in prefixes) {
                for (offset in 0 until count) {
                    val span = Span(start, end - offset)
                    val label = source.slice(span)
                    val lookup = name.dropLast(offset)

                    for (kind in kinds) {
                        yield(ReferenceEmbeddingCandidate(span, kind, lookup, label))
                    }
                }
            }
        }

    val candidates: List<ReferenceEmbeddingCandidate> by lazy {
        buildList {
            for (target in this@ReferenceEmbeddingPlan.targets) {
                addAll(target.candidates())
            }
        }
    }

    /** The first successful resolution consumes the corresponding source range. */
    fun apply(resolve: (ReferenceKind, String) -> String?): String {
        val edits = mutableListOf<SourceEdit>()
        var position = 0

        for (target in targets) {
            if (target.start < position) continue

            for (candidate in target.candidates()) {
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
                break
            }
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
