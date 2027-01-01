package jp.traq.markdown.sdk.internal

import jp.traq.markdown.core.Document
import jp.traq.markdown.core.SnapshotList
import jp.traq.markdown.core.Span
import jp.traq.markdown.sdk.*
import jp.traq.markdown.sdk.spi.DocumentMode
import jp.traq.markdown.sdk.spi.ProjectionReply
import jp.traq.markdown.sdk.spi.checkedSpan
import jp.traq.markdown.sdk.spi.decodeProtocol
import jp.traq.markdown.sdk.spi.decodeReply
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonArray

private val emptyResults = JsonArray(emptyList())

internal fun BinaryLayout.checkResponse(
    bytes: ByteArray,
    magic: FrameField,
    expected: Int,
) {
    limits.checkedOutput(bytes)
    if (bytes.size >= 4 && magic.read(bytes) == expected) return

    // Only top-level failures use the JSON envelope.
    decodeReply(bytes)
    error("Expected a binary response")
}

/** A null result count selects the syntax-only operation. A projection always carries an array, even for zero jobs. */
internal fun BinaryLayout.readReply(
    bytes: ByteArray,
    original: String,
    mode: DocumentMode,
    resultCount: Int?,
): ProjectionReply =
    decodeProtocol("TFMR reply") {
        checkResponse(bytes, Reply.magic, REPLY_MAGIC)
        check(bytes.size >= Reply.SIZE)
        val documentSize = Reply.document.read(bytes)
        val syntaxSize = Reply.syntax.read(bytes)
        val resultsSize = Reply.results.read(bytes)

        check(documentSize >= 0 && (documentSize > 0) == (mode != DocumentMode.OMIT)) { "Unexpected document section" }
        check(syntaxSize >= 0 && (syntaxSize > 0) == (mode == DocumentMode.WITH_SYNTAX)) { "Unexpected syntax section" }
        check(resultsSize >= 0 && (resultsSize > 0) == (resultCount != null)) { "Unexpected results section" }
        check(Reply.SIZE.toLong() + documentSize + syntaxSize + resultsSize == bytes.size.toLong()) { "Invalid section sizes" }

        val syntaxAt = Reply.SIZE + documentSize
        val resultsAt = syntaxAt + syntaxSize
        val document =
            when (mode) {
                DocumentMode.OMIT -> {
                    null
                }

                DocumentMode.PLAIN -> {
                    readDocumentSection(bytes, original, Reply.SIZE, syntaxAt)
                }

                DocumentMode.WITH_SYNTAX -> {
                    val owner = readDocumentSection(bytes, original, Reply.SIZE, syntaxAt)
                    SyntaxDocument(owner, FrameReader(bytes, syntaxAt, resultsAt).syntax(owner))
                }
            }

        val results =
            if (resultCount == null) {
                emptyResults
            } else {
                ContractJson.parse(bytes, resultsAt).jsonArray.also {
                    check(it.size == resultCount) { "Unexpected result count" }
                }
            }

        ProjectionReply(document, results)
    }

private fun FrameReader.syntax(document: Document): SyntaxRecords {
    val source = document.sourceText
    val maxBytes = source.byteLength * 4

    fun spans() =
        list {
            val span = checkedSpan(uint(), uint())
            check(span in source) { "Invalid syntax span" }
            span
        }

    fun prefix(ranges: SnapshotList<Span>): SyntaxMarker.Prefix {
        val columns = uint()
        check(columns <= maxBytes + 4) { "Invalid marker width" }

        return SyntaxMarker.Prefix(columns = columns, spans = ranges, text = string(maxBytes))
    }

    fun readMarkers() =
        list {
            val kind = checkNotNull(MarkerKind.entries.getOrNull(byte()))
            val ranges = spans()

            when (kind) {
                MarkerKind.OPEN -> SyntaxMarker.Open(ranges)
                MarkerKind.CLOSE -> SyntaxMarker.Close(ranges)
                MarkerKind.INFO -> SyntaxMarker.Info(ranges)
                MarkerKind.SEPARATOR -> SyntaxMarker.Separator(ranges)
                MarkerKind.DEFINITION -> SyntaxMarker.Definition(ranges)
                MarkerKind.PREFIX -> prefix(ranges)
            }
        }

    val nodes = SnapshotList(document.nodeCount) { if (boolean()) SourceSyntax(spans(), readMarkers()) else null }
    return SyntaxRecords(detached = readMarkers(), nodes = nodes).also { finish() }
}
