package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.utf8ByteLength
import jp.traq.markdown.runtime.traq.internal.Native
import jp.traq.markdown.runtime.traq.internal.decodeReferenceEmbedding
import jp.traq.markdown.runtime.traq.internal.encode
import jp.traq.markdown.sdk.ErrorCode
import jp.traq.markdown.sdk.MarkdownError
import jp.traq.markdown.sdk.MarkdownException
import jp.traq.markdown.sdk.Output
import jp.traq.markdown.sdk.spi.withOperation
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.decodeFromJsonElement
import kotlin.jvm.JvmInline
import kotlin.uuid.Uuid

/** Link origin for extraction and rendering. An empty value uses the backend default. */
@JvmInline
value class Origin(
    val value: String,
)

typealias ReferenceKind = jp.traq.markdown.plugins.traq.ReferenceKind
typealias ReferenceEmbeddingPlan = jp.traq.markdown.profile.traq.ReferenceEmbeddingPlan
typealias ReferenceEmbeddingCandidate = jp.traq.markdown.profile.traq.ReferenceEmbeddingCandidate

private inline fun <reified T> DocumentProjection.output(): Output<T> =
    Native.binding.output(encode()) { value, _ -> Json.decodeFromJsonElement<T>(value) }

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
    lineBreaks: WhitespacePolicy? = null,
    spoilers: SpoilerPolicy = SpoilerPolicy.MASK,
    attachmentLabel: String? = null,
    citationLabel: String? = null,
): Output<String> =
    withOperation("plainText") {
        attachmentLabel?.utf8ByteLength("$.attachmentLabel")
        citationLabel?.utf8ByteLength("$.citationLabel")

        val options =
            PlainTextRendererOptions(
                origin = checkedOrigin(origin),
                whitespace = whitespace,
                lineBreaks = lineBreaks,
                spoilers = spoilers,
                attachmentLabel = attachmentLabel,
                citationLabel = citationLabel,
            )

        DocumentProjection.PlainText(options).output()
    }

fun extractMessage(origin: Origin = Origin("")): Output<MessageExtraction> =
    withOperation("extractMessage") {
        DocumentProjection.Extract(MessageExtractorOptions(checkedOrigin(origin))).output()
    }

private fun referenceId(raw: String): Uuid? {
    val id =
        if (raw.startsWith('{') && raw.endsWith('}')) {
            raw.substring(1, raw.lastIndex)
        } else {
            raw.removePrefix("urn:uuid:")
        }

    return Uuid.parseOrNull(id)
}

/** Matches direct and group mentions by UUID, skipping invalid IDs independently. */
fun References.mentionsUser(
    userId: String,
    groupIds: Collection<String> = emptyList(),
): Boolean {
    val user = referenceId(userId)
    if (user != null && mentions.any { referenceId(it) == user }) return true
    if (groupMentions.isEmpty() || groupIds.isEmpty()) return false

    val mentioned = groupMentions.mapNotNullTo(mutableSetOf(), ::referenceId)
    return groupIds.any { referenceId(it) in mentioned }
}

class ReferenceOutputs internal constructor() {
    val embeddingPlan: Output<ReferenceEmbeddingPlan> =
        Native.binding.output(DocumentProjection.PlanReferenceEmbedding.encode(), ::decodeReferenceEmbedding)

    val unembeddedSource: Output<String> = DocumentProjection.UnembedReferences.output()
}

val references: ReferenceOutputs by lazy { ReferenceOutputs() }
