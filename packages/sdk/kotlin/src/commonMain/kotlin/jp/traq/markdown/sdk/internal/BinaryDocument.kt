@file:OptIn(DocumentConstructionApi::class)

package jp.traq.markdown.sdk.internal

import jp.traq.markdown.core.*
import jp.traq.markdown.core.spi.DocumentConstructionApi
import jp.traq.markdown.core.spi.buildDocument
import jp.traq.markdown.sdk.*
import jp.traq.markdown.sdk.spi.decodeProtocol

internal fun BinaryLayout.readFrame(
    bytes: ByteArray,
    original: String,
): Document =
    decodeProtocol("TFMB document") {
        checkResponse(bytes, Header.magic, MAGIC)
        readDocumentSection(bytes, original, 0, bytes.size)
    }

internal fun BinaryLayout.readDocumentSection(
    bytes: ByteArray,
    original: String,
    start: Int,
    sectionEnd: Int,
): Document {
    val size = sectionEnd - start
    check(size >= Header.SIZE && Header.magic.read(bytes, start) == MAGIC) { "Expected a TFMB document" }
    val count = Header.count.read(bytes, start)
    check(count in 0..documentLimits.nodes)
    val payload = Header.payload.read(bytes, start)
    val source = Header.source.read(bytes, start)
    check(payload >= 0 && (count > 0 || payload == 0))
    check(source == EXTERNAL_SOURCE || source in 0..documentLimits.sourceBytes)

    val length = if (source == EXTERNAL_SOURCE) 0 else source
    val tableSize = Header.SIZE + Record.SIZE * count
    check(tableSize.toLong() + payload + length == size.toLong())
    val recordsAt = start + Header.SIZE
    if (count > 0) check(Record.offset.read(bytes, recordsAt) == 0)

    val base = start + tableSize
    val text =
        if (source == EXTERNAL_SOURCE) {
            original
        } else {
            bytes.decodeToString(base + payload, sectionEnd, throwOnInvalidSequence = true)
        }

    check(text == original) { "TFMB source does not match request" }

    val input = SourceText(text)
    val elements = ElementBudget()
    var offset = 0
    var position = 0

    fun DocumentBuilder.readChildren(
        expectedParent: Int,
        until: Int,
    ) {
        while (position < until) {
            val id = position++
            val at = recordsAt + Record.SIZE * id
            val parent = Record.parent.read(bytes, at)
            val end = Record.end.read(bytes, at)
            check(parent == expectedParent && end in position..until) { "Invalid preorder subtree" }
            val span = Span(Record.startByte.read(bytes, at), Record.endByte.read(bytes, at))
            check(span in input)
            val index = Record.kind.read(bytes, at)
            val (kind, field) = checkNotNull(kinds.getOrNull(index))
            val next = if (id + 1 == count) payload else Record.offset.read(bytes, at + Record.SIZE)
            check(next in offset..payload)
            val flags = Record.flags.read(bytes, at)
            check(flags == 0 || (flags == SOURCE_TEXT && index == sourceTextId && next == offset))
            val reader = FrameReader(bytes, base + offset, base + next, if (flags == SOURCE_TEXT) input.slice(span) else null, elements)
            val data = field.read(reader)
            reader.finish()
            offset = next
            if (position == end) {
                node(kind, span, data)
            } else {
                node(kind, span, data) { readChildren(id, end) }
            }
        }
    }

    return schema.buildDocument(input) { readChildren(ROOT, count) }
}

/** Standalone frames include the original source, without syntax or runtime data. */
internal fun BinaryLayout.writeFrame(document: Document): ByteArray {
    val base = Header.SIZE + Record.SIZE * document.nodeCount
    val writer = FrameWriter(base, limits.input)
    var position = 0

    fun invalidNode(
        node: Node,
        path: String,
        message: String,
        cause: Throwable? = null,
    ): Nothing {
        val indices =
            buildList {
                var current = node

                while (true) {
                    val parent = document.parentOf(current)
                    add((parent?.children ?: document.children).indexOf(current).toLong())
                    current = parent ?: break
                }

                reverse()
            }

        throw MarkdownException(
            MarkdownError(
                code = ErrorCode.INVALID_DOCUMENT,
                message = message,
                path = path,
                nodePath = SnapshotList.copyOf(indices),
                span = node.span,
            ),
            cause = cause,
        )
    }

    fun write(
        node: Node,
        parent: Int,
    ) {
        val id = position++
        val path = "$.records[$id]"
        val at = Header.SIZE + Record.SIZE * id
        val index = ids[node.kind] ?: invalidNode(node, "$path.kind", "Unknown node kind: ${node.kind}")
        Record.kind.write(writer.bytes, index, at)
        Record.parent.write(writer.bytes, parent, at)
        Record.startByte.write(writer.bytes, node.span.start, at)
        Record.endByte.write(writer.bytes, node.span.end, at)
        Record.offset.write(writer.bytes, writer.size - base, at)
        val start = writer.size
        if (index == sourceTextId) writer.sourceText = document.slice(node.span)
        try {
            kinds[index].second.write(writer, node.payload)
        } catch (error: IllegalArgumentException) {
            invalidNode(node, "$path.data", "Invalid payload for ${node.kind}", error)
        }

        if (index == sourceTextId && writer.size == start) Record.flags.write(writer.bytes, SOURCE_TEXT, at)
        for (child in node.children) write(child, id)
        Record.end.write(writer.bytes, position, at)
    }
    for (root in document.children) write(root, ROOT)
    Header.magic.write(writer.bytes, MAGIC)
    Header.count.write(writer.bytes, document.nodeCount)
    Header.payload.write(writer.bytes, writer.size - base)
    Header.source.write(writer.bytes, document.sourceText.byteLength)
    writer.append(document.sourceText.bytes())
    return writer.bytes.copyOf(writer.size)
}
