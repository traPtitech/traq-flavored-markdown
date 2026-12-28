package jp.traq.markdown.sdk

import jp.traq.markdown.sdk.spi.*
import kotlin.test.*

class SyntaxTest {
    @Test
    fun distinguishesEmptyPrefixMetadataFromAbsentFields() {
        val syntax = byteArrayOf(2, 2, 0, 0, 0, 0, 0)
        val document = testBinding.codec.decodeSyntax(replyFrame(emptyFrame(), syntax), "")
        val (prefix, open) = document.detachedMarkers

        assertEquals(SyntaxMarkerKind.PREFIX, prefix.kind)
        assertEquals(0L, prefix.columns)
        assertEquals("", prefix.text)

        assertEquals(SyntaxMarkerKind.OPEN, open.kind)
        assertNull(open.columns)
        assertNull(open.text)
    }

    @Test
    fun protectsDecodedMarkersAndTheirSpans() {
        val marker = byteArrayOf(1, 0, 1, 0, 3)
        val call: TestCall = { _, _ -> replyFrame(document = emptyFrame(), syntax = marker) }
        val parsed =
            testBinding.openRuntime().use { runtime ->
                runtime.openGrammar { TestBackend(call) }.withOutput(ast.withSyntax()).parse("日")
            }

        val markers = parsed.detachedMarkers
        val spans = markers.single().spans

        for (list in listOf(markers, spans)) {
            if (list is MutableList<*>) {
                assertFailsWith<UnsupportedOperationException> { list.clear() }
            }
        }

        val markerSpans = parsed.detachedMarkers.single().spans
        assertEquals("日", parsed.slice(markerSpans.single()))
    }

    @Test
    fun rejectsBrokenMarkerSpansAndPrefixMetadata() {
        for (marker in listOf(
            byteArrayOf(1, 0, 1, 1, 3), // Span splits the first UTF-8 character.
            byteArrayOf(1, 2, 0), // Missing prefix metadata.
            byteArrayOf(1, 2, 0, 0), // Prefix width without continuation text.
            byteArrayOf(1, 0, 0, 0, 0), // Prefix fields on an opening marker.
            byteArrayOf(1, 2, 0, 17, 1, 32), // Too many columns.
            byteArrayOf(1, 2, 0, 1, 13) + "あいうえ!".encodeToByteArray(), // Prefix exceeds 12 UTF-8 bytes.
            byteArrayOf(1, 6, 0), // Unknown tag.
            byteArrayOf(0, 1), // Trailing data.
        )) {
            val call: TestCall = { _, _ -> replyFrame(document = emptyFrame(), syntax = marker) }
            testBinding.openRuntime().use { runtime ->
                val parser = runtime.openGrammar { TestBackend(call) }.withOutput(ast.withSyntax())
                assertFailsWith<ProtocolException> { parser.parse("日") }
            }
        }
        assertFailsWith<ProtocolException> { checkedSpan(0, 4294967295) }
        assertFailsWith<ProtocolException> { checkedSpan(2, 1) }
    }
}
