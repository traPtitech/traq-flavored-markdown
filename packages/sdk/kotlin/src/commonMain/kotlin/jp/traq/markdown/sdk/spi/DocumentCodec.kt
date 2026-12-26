@file:OptIn(jp.traq.markdown.core.spi.DocumentConstructionApi::class)

package jp.traq.markdown.sdk.spi

import jp.traq.markdown.core.Document
import jp.traq.markdown.core.DocumentSchema
import jp.traq.markdown.core.ValidationError
import jp.traq.markdown.sdk.ErrorCode
import jp.traq.markdown.sdk.MarkdownError
import jp.traq.markdown.sdk.MarkdownException
import jp.traq.markdown.sdk.SyntaxDocument
import jp.traq.markdown.sdk.internal.*
import kotlinx.serialization.json.JsonArray

/** Document and reply operations bound to one schema and wire layout, independent of any open handle. */
@RuntimeImplementationApi
class DocumentCodec internal constructor(
    schema: DocumentSchema,
    layout: JsonArray,
    limits: TransferLimits,
    sourceText: SourceTextLayout?,
) {
    private val binary = BinaryLayout(layout, limits, schema, sourceText)

    fun encode(document: Document): ByteArray {
        validate(document)
        return binary.writeFrame(document)
    }

    internal fun validate(document: Document) {
        try {
            document.validateFor(binary.schema)
        } catch (error: ValidationError) {
            val code =
                when (error.code) {
                    ValidationError.Code.INVALID_DOCUMENT -> ErrorCode.INVALID_DOCUMENT
                    ValidationError.Code.INVALID_EDIT -> ErrorCode.INVALID_EDIT
                    ValidationError.Code.INVALID_UTF8 -> ErrorCode.INVALID_UTF8
                    ValidationError.Code.RESOURCE_LIMIT -> ErrorCode.RESOURCE_LIMIT
                }

            throw MarkdownException(
                MarkdownError(
                    code = code,
                    message = error.message ?: "Invalid document",
                    path = error.path,
                    nodePath = error.nodePath,
                    span = error.span,
                    resource = error.resource,
                    limit = error.limit,
                    actual = error.actual,
                ),
                cause = error,
            )
        }
    }

    internal fun decode(
        bytes: ByteArray,
        source: String,
    ): Document = binary.readFrame(bytes, source)

    internal fun decodeSyntax(
        bytes: ByteArray,
        source: String,
    ): SyntaxDocument {
        val reply = binary.readReply(bytes, source, includeDocument = true, includeSyntax = true, resultCount = null)
        return checkNotNull(reply.syntax)
    }

    /** Decode TFMR sections against the outputs selected in the projection request. */
    fun decodeProjection(
        bytes: ByteArray,
        source: String,
        includeDocument: Boolean,
        resultCount: Int,
        includeSyntax: Boolean = false,
    ): ProjectionReply {
        require(!includeSyntax || includeDocument) { "Syntax requires a document" }
        require(resultCount >= 0) { "Negative result count" }
        return binary.readReply(bytes, source, includeDocument, includeSyntax, resultCount)
    }
}

@RuntimeImplementationApi
class ProjectionReply internal constructor(
    val document: Document?,
    val syntax: SyntaxDocument?,
    val results: JsonArray,
)
