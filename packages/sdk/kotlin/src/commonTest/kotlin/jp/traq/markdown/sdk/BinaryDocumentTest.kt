package jp.traq.markdown.sdk

import jp.traq.markdown.core.*
import jp.traq.markdown.core.schema.*
import jp.traq.markdown.sdk.internal.*
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonArray
import kotlin.test.*

private val emptyLayout = BinaryLayout(JsonArray(emptyList()), TransferLimits(1024, 1024), DocumentSchema(emptyMap()))

internal fun emptyFrame(): ByteArray {
    val header = ByteArray(Header.SIZE)
    Header.magic.write(header, MAGIC)
    Header.source.write(header, EXTERNAL_SOURCE)
    return header
}

class BinaryDocumentTest {
    private data object Stub : Payload

    private data class Box<T>(
        val value: T,
    ) : Payload

    private val schema = DocumentSchema(mapOf("test.stub" to nodeDefinition<Stub>("inline", Children.Leaf, singleton(Stub))))
    private val layout =
        BinaryLayout(Json.parseToJsonElement("""[["test.stub",{"object":[]}]]""").jsonArray, TransferLimits(1024, 1024), schema)

    @Test
    fun rejectsEmptyKindAndFieldNamesEvenWhenTheyMatchTheSchema() {
        val emptyKind = DocumentSchema(mapOf("" to nodeDefinition<Stub>("inline", Children.Leaf, singleton(Stub))))
        val emptyField =
            record<Box<String>> {
                val value = field("", Box<String>::value, StringShape)
                construct { Box(it[value]) }
            }

        assertFailsWith<IllegalArgumentException> {
            BinaryLayout(Json.parseToJsonElement("""[["",{"object":[]}]]""").jsonArray, TransferLimits(1024, 1024), emptyKind)
        }
        assertFailsWith<IllegalArgumentException> { bindRecord(emptyField) }
    }

    @Test
    fun layoutDepthIncludesTheRootRecord() {
        fun <T> wrap(inner: PayloadShape<T>) = record(Box<T>::value, inner, ::Box)

        var shape: RecordShape<out Payload> = singleton(Stub)
        repeat(31) { shape = wrap(shape) }

        bindRecord(shape)
        assertFailsWith<IllegalArgumentException> { bindRecord(wrap(shape)) }
    }

    @Test
    fun checksSectionsBeforeAllocatingRecords() {
        val frame = emptyFrame()
        for (invalid in listOf(
            frame.copyOf(4),
            frame + 0.toByte(),
            frame.copyOf().also { Header.count.write(it, Int.MAX_VALUE) },
            frame.copyOf().also { Header.payload.write(it, -1) },
            frame.copyOf().also { Header.source.write(it, -2) },
            replyFrame(document = frame, syntax = byteArrayOf(0)),
            replyFrame(results = "[]"),
        )) {
            assertFailsWith<ProtocolException> { emptyLayout.readFrame(invalid, "") }
        }
    }

    @Test
    fun checksRecordBoundariesBeforeDecodingPayloads() {
        val frame = emptyFrame() + ByteArray(Record.SIZE)
        Header.count.write(frame, 1)
        Record.parent.write(frame, ROOT, Header.SIZE)
        Record.end.write(frame, 1, Header.SIZE)
        for ((field, value) in listOf(
            Record.parent to 0,
            Record.end to 0,
            Record.end to 2,
            Record.flags to SOURCE_TEXT,
            Record.kind to 1,
            Record.offset to 1,
            Record.endByte to 1,
        )) {
            val invalid = frame.copyOf()
            field.write(invalid, value, Header.SIZE)
            assertFailsWith<ProtocolException> { layout.readFrame(invalid, "") }
        }
    }

    @Test
    fun rejectsNonCanonicalLengthsAndBadRecordBoundariesBeforeReadingFields() {
        val frame = emptyFrame() + ByteArray(Record.SIZE * 2)
        Header.count.write(frame, 2)
        Record.parent.write(frame, ROOT, Header.SIZE)
        Record.end.write(frame, 3, Header.SIZE)
        assertFailsWith<ProtocolException> { layout.readFrame(frame, "") }
        Header.payload.write(frame, Int.MAX_VALUE)
        assertFailsWith<ProtocolException> { layout.readFrame(frame, "") }
    }

    @Test
    fun acceptsOnlyCanonicalUnsignedIntegers() {
        for (bytes in listOf(byteArrayOf(-128), byteArrayOf(-128, 0), byteArrayOf(-1, -1, -1, -1, 16))) {
            assertFailsWith<IllegalStateException> { FrameReader(bytes, 0, bytes.size).uint() }
        }
        val out = FrameWriter(1, 6)
        out.uint(0xffffffffL)
        assertEquals(0xffffffffL, FrameReader(out.bytes, 1, out.size).uint())
        val error = assertFailsWith<MarkdownException> { out.byte(0) }.error
        assertEquals(ErrorCode.RESOURCE_LIMIT, error.code)
        assertEquals("input_bytes", error.resource)
        assertEquals(6L, error.limit)
        assertNull(error.actual)
    }
}
