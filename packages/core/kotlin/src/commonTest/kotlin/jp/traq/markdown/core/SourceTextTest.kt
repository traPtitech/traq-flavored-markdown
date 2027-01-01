package jp.traq.markdown.core

import kotlin.test.*

class SourceTextTest {
    @Test
    fun countsUnicodeScalarsForStringConstraints() {
        assertEquals(0, "".unicodeScalarCount())
        assertFalse("😀".unicodeScalarCount() in 2L..2L)
        assertTrue("日😀".unicodeScalarCount() in 2L..2L)
        assertEquals(2, "e\u0301".unicodeScalarCount())
        assertFailsWith<ValidationError> { "\uD800".unicodeScalarCount() }
    }

    @Test
    fun asciiOffsetsMatchEveryBoundaryAndBytesAreIndependent() {
        val source = SourceText("abc\r\n\u0000")
        source.bytes().fill(0)
        assertEquals("bc\r", source.slice(Span(1, 4)))
        assertEquals(source.text, source.bytes().decodeToString())

        for (offset in 0..source.byteLength) {
            assertEquals(offset, source.utf16Offset(offset))
            assertEquals(offset, source.byteOffset(offset))
        }

        for (offset in listOf(-1, source.byteLength + 1)) {
            assertFalse(source.isBoundary(offset))
            assertFailsWith<ValidationError> { source.utf16Offset(offset) }
            assertFailsWith<ValidationError> { source.byteOffset(offset) }
        }
    }

    @Test
    fun indexesOriginalUtf8AndKotlinStringBoundaries() {
        val text = "\uFEFFé\r\n\u0000😀日"
        val source = SourceText(text)
        val boundaries = mapOf(0 to 0, 3 to 1, 5 to 2, 6 to 3, 7 to 4, 8 to 5, 12 to 7, 15 to 8)
        assertEquals(15, source.byteLength)
        for (byte in -1..16) {
            val unit = boundaries[byte]
            assertEquals(unit != null, source.isBoundary(byte))
            if (unit != null) {
                assertEquals(unit, source.utf16Offset(byte))
                assertEquals(byte, source.byteOffset(unit))
                assertEquals(text.substring(unit), source.slice(Span(byte, source.byteLength)))
            } else {
                assertFailsWith<ValidationError> { source.utf16Offset(byte) }
            }
        }
        for (unit in listOf(-1, 6, 9)) assertFailsWith<ValidationError> { source.byteOffset(unit) }
        source.bytes().fill(0)
        assertEquals(text, source.slice(Span(0, 15)))
        assertEquals(0, SourceText("").byteOffset(0))
    }

    @Test
    fun editsUseOriginalOrderedSpansAndRejectInvalidInput() {
        val source = SourceText("😀é!")
        val remove = SourceEdit(Span(0, 4), "")
        val replace = SourceEdit(Span(4, 6), "e")
        val insert = SourceEdit(Span(4, 4), "+")
        assertEquals("++e!", source.replace(listOf(remove, insert, insert, replace)))
        for (edits in listOf(listOf(remove, remove), listOf(insert, remove), listOf(replace, insert))) {
            val error = assertFailsWith<ValidationError> { source.replace(edits) }
            assertEquals("$.edits[1].span", error.path)
            assertEquals(edits[1].span, error.span)
            assertEquals(ValidationError.Code.INVALID_EDIT, error.code)
        }
        for (span in listOf(Span(-1, 4), Span(0, 1), Span(6, 4), Span(0, 8))) {
            assertEquals(span, assertFailsWith<ValidationError> { source.slice(span) }.span)
            val error = assertFailsWith<ValidationError> { source.replace(listOf(SourceEdit(span, ""))) }
            assertEquals(ValidationError.Code.INVALID_EDIT, error.code)
            assertEquals("$.edits[0].span", error.path)
            assertEquals(span, error.span)
        }
        val error =
            assertFailsWith<ValidationError> {
                source.replace(listOf(insert.copy(text = "\uD800"), insert.copy(text = "\uDC00")))
            }
        assertEquals(ValidationError.Code.INVALID_UTF8, error.code)
        assertEquals("$.edits[0].text", error.path)
        assertEquals(insert.span, error.span)
        assertEquals("😀é!", source.text)
    }

    @Test
    fun checksUnicodeIndependentlyOfDocumentLimits() {
        val source = SourceText("é".repeat(documentLimits.sourceBytes / 2 + 1))

        assertEquals("é", source.slice(Span(documentLimits.sourceBytes, source.byteLength)))
        assertEquals(ValidationError.Code.INVALID_UTF8, assertFailsWith<ValidationError> { SourceText("\uDC00") }.code)
    }
}
