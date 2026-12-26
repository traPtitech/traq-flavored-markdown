package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.utf8ByteLength
import jp.traq.markdown.runtime.traq.internal.Native
import jp.traq.markdown.runtime.traq.internal.Projection
import jp.traq.markdown.sdk.ErrorCode
import jp.traq.markdown.sdk.MarkdownError
import jp.traq.markdown.sdk.MarkdownException
import jp.traq.markdown.sdk.Output
import kotlin.jvm.JvmInline

/** Link origin for extraction and rendering. An empty value uses the backend default. */
@JvmInline
value class Origin(
    val value: String,
)

typealias ReferenceEmbeddingPlan = jp.traq.markdown.profile.traq.ReferenceEmbeddingPlan
typealias ReferenceEmbeddingCandidate = jp.traq.markdown.profile.traq.ReferenceEmbeddingCandidate

private fun <T> Projection<T>.output(): Output<T> = Native.binding.output(encode(), ::decode)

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
): Output<String> = Projection.PlainText(PlainTextRendererOptions(checkedOrigin(origin), whitespace)).output()

fun extractMessage(origin: Origin = Origin("")): Output<MessageExtraction> =
    Projection.Extract(MessageExtractorOptions(checkedOrigin(origin))).output()

class ReferenceOutputs internal constructor() {
    val embeddingPlan: Output<ReferenceEmbeddingPlan> = Projection.PlanReferenceEmbedding.output()
    val unembeddedSource: Output<String> = Projection.UnembedReferences.output()
}

val references: ReferenceOutputs by lazy { ReferenceOutputs() }
