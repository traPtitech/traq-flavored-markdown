package jp.traq.markdown.runtime.traq.internal

import jp.traq.markdown.core.SourceText
import jp.traq.markdown.runtime.traq.*
import jp.traq.markdown.sdk.spi.*
import kotlinx.serialization.json.*

internal fun encodeProjections(
    source: String,
    includeDocument: Boolean,
    jobs: List<Projection>,
    includeSyntax: Boolean = false,
): ByteArray {
    require(!includeSyntax || includeDocument) { "Syntax requires a document" }
    validateSource(source)

    val request =
        buildJsonObject {
            put("source", source)
            put("ast", includeDocument)
            if (includeSyntax) put("syntax", true)
            put("jobs", JsonArray(jobs.map { it.encode() }))
        }

    return encodeUtf8(request.toString(), "$.origin")
}

internal fun decodeProjections(
    frame: ProjectionReply,
    jobs: List<Projection>,
    source: String,
): ParseResult =
    decodeProtocol("traQ projections") {
        val document = frame.document
        var extraction: MessageExtraction? = null
        var text: String? = null
        var plan: ReferenceEmbeddingPlan? = null
        var unembedded: String? = null

        jobs.forEachIndexed { index, job ->
            val value = frame.results[index]
            when (job) {
                is Projection.Extract -> extraction = job.decode(value)
                is Projection.PlainText -> text = job.decode(value)
                is Projection.PlanReferenceEmbedding -> plan = job.decode(value, document?.sourceText ?: SourceText(source))
                is Projection.UnembedReferences -> unembedded = job.decode(value)
            }
        }

        ParseResult(document, extraction, text, plan, unembedded)
    }
