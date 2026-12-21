@file:OptIn(DocumentConstructionApi::class)

package jp.traq.markdown.plugins.commonmark

import jp.traq.markdown.core.*
import jp.traq.markdown.core.spi.DocumentConstructionApi
import jp.traq.markdown.core.spi.buildDocument
import kotlin.test.*

class TextTest {
    @Test
    fun typedBuildersSelectKindsAndShareImmutablePayloads() {
        val data = Text("a")
        val span = Span(0, 1)
        val document =
            schema.buildDocument(SourceText("a")) {
                node(span, Paragraph) { node(span, data) }
            }
        val paragraph = document.children.single()
        assertEquals("commonmark.paragraph", paragraph.kind)
        val leaf = paragraph.children.single()
        assertEquals("commonmark.text", leaf.kind)
        assertSame(data, leaf.payload)
    }

    @Test
    fun chargesPayloadBytesAcrossSiblingsAndRejectsInvalidUnicode() {
        val chunk = "😀".repeat(16384)
        val count = documentLimits.payloadBytes / 65536
        val error =
            assertFailsWith<ValidationError> {
                schema.buildDocument(SourceText("")) {
                    repeat(count) { node(Span(0, 0), Text(chunk)) }
                    node(Span(0, 0), Text("a"))
                }
            }

        assertEquals("payload_bytes", error.resource)
        assertEquals("$.children[$count].data", error.path)

        val unicode =
            assertFailsWith<ValidationError> {
                schema.buildDocument(SourceText("")) { node(Span(0, 0), Text("\uD800")) }
            }
        assertEquals(ValidationError.Code.INVALID_UTF8, unicode.code)
    }
}
