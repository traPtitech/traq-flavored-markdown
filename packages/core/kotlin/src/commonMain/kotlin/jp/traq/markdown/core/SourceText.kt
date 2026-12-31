package jp.traq.markdown.core

/** Half-open UTF-8 byte range in the original Markdown. */
data class Span(
    val start: Int,
    val end: Int,
)

data class SourceEdit(
    val span: Span,
    val text: String,
)

/** Exact source bytes. Offsets always refer to the original text, including BOM and CRLF. */
class SourceText(
    val text: String,
) {
    private val utf8: ByteArray? = if (text.all { it.code < 0x80 }) null else text.utf8("$.source")
    val byteLength: Int = utf8?.size ?: text.length

    override fun toString(): String = text

    fun bytes(): ByteArray = utf8?.copyOf() ?: text.encodeToByteArray()

    fun isBoundary(offset: Int): Boolean {
        if (offset !in 0..byteLength) return false

        return utf8 == null || offset == byteLength || utf8[offset].toInt() and 0xc0 != 0x80
    }

    operator fun contains(span: Span): Boolean = span.start <= span.end && isBoundary(span.start) && isBoundary(span.end)

    fun slice(span: Span): String {
        if (span !in this) throw ValidationError("$.span", INVALID_SPAN, span = span)

        return utf8?.decodeToString(span.start, span.end, throwOnInvalidSequence = true)
            ?: text.substring(span.start, span.end)
    }

    private class Offsets(
        val utf8ToUtf16: IntArray,
        val utf16ToUtf8: IntArray,
    )

    private val offsets by lazy {
        val utf8ToUtf16 = IntArray(byteLength)
        val utf16ToUtf8 = IntArray(text.length)
        var unit = 0

        for (byte in 0 until byteLength) {
            if (!isBoundary(byte)) continue

            utf8ToUtf16[byte] = unit
            utf16ToUtf8[unit] = byte
            unit += if (text[unit].isHighSurrogate()) 2 else 1
        }

        Offsets(utf8ToUtf16, utf16ToUtf8)
    }

    fun utf16Offset(byteOffset: Int): Int {
        if (!isBoundary(byteOffset)) throw ValidationError("$.offset", "Invalid UTF-8 boundary")
        if (utf8 == null || byteOffset == 0) return byteOffset
        if (byteOffset == byteLength) return text.length

        return offsets.utf8ToUtf16[byteOffset]
    }

    fun byteOffset(utf16Offset: Int): Int {
        if (utf16Offset !in 0..text.length || text.getOrNull(utf16Offset)?.isLowSurrogate() == true) {
            throw ValidationError("$.offset", "Invalid UTF-16 boundary")
        }

        if (utf8 == null || utf16Offset == 0) return utf16Offset
        if (utf16Offset == text.length) return byteLength

        return offsets.utf16ToUtf8[utf16Offset]
    }

    /** Apply ordered, disjoint edits without rebasing later offsets or modifying the document. */
    fun replace(edits: Iterable<SourceEdit>): String =
        buildString {
            var position = 0

            for ((index, edit) in edits.withIndex()) {
                val [span, replacement] = edit

                if (span !in this@SourceText) {
                    throw ValidationError("$.edits[$index].span", INVALID_SPAN, ValidationError.Code.INVALID_EDIT, span = span)
                }

                if (span.start < position) {
                    throw ValidationError(
                        "$.edits[$index].span",
                        "Source edits must be ordered and disjoint",
                        ValidationError.Code.INVALID_EDIT,
                        span = span,
                    )
                }

                if (!replacement.isWellFormed()) {
                    throw ValidationError("$.edits[$index].text", "Invalid Unicode", ValidationError.Code.INVALID_UTF8, span = span)
                }

                append(slice(Span(position, span.start)))
                append(replacement)
                position = span.end
            }

            append(slice(Span(position, byteLength)))
        }
}

private const val INVALID_SPAN = "Span is outside source or splits UTF-8"
