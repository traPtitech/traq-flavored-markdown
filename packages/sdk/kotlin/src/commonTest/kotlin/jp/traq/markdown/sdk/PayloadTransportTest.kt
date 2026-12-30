@file:OptIn(DocumentConstructionApi::class)

package jp.traq.markdown.sdk

import jp.traq.markdown.core.*
import jp.traq.markdown.core.schema.*
import jp.traq.markdown.core.spi.DocumentConstructionApi
import jp.traq.markdown.core.spi.buildDocument
import jp.traq.markdown.sdk.internal.*
import jp.traq.markdown.sdk.spi.*
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlin.test.*

class PayloadTransportTest {
    private data class Text(
        val literal: String,
    ) : Payload

    private val schema =
        DocumentSchema(mapOf("custom.literal" to nodeDefinition<Text>("inline", Children.Leaf, record(Text::literal, StringShape, ::Text))))
    private val shape = """{"object":[["literal","string"]]}"""
    private val entries = Json.parseToJsonElement("""[["custom.literal",$shape]]""").jsonArray
    private val sourceText = SourceTextLayout("custom.literal", "literal")
    private val layout = BinaryLayout(entries, TransferLimits(1024, 1024), schema, sourceText)

    @Test
    fun roundTripsTypedPayloadsAndDetachesTheFrame() {
        fun build(value: String) = schema.buildDocument(SourceText("日")) { node("custom.literal", Span(0, 3), Text(value)) }

        val original = build("日")
        val frame = layout.writeFrame(original)
        assertEquals(SOURCE_TEXT, Record.flags.read(frame, Header.SIZE))
        val parsed = layout.readFrame(frame, "日")
        frame.fill(0)
        assertEquals(Text("日"), parsed.children.single().payload)
        val encoded = layout.writeFrame(build("new"))
        assertEquals(0, Record.flags.read(encoded, Header.SIZE))
        val result = layout.readFrame(encoded, "日")
        assertEquals(Text("new"), result.children.single().payload)
        assertEquals(Text("日"), parsed.children.single().payload)
    }

    @Test
    fun schemaFieldNamesSurviveKotlinPropertyRenames() {
        data class Renamed(
            val content: String,
        ) : Payload
        val shape =
            record<Renamed> {
                val value = field("literal", Renamed::content, StringShape)
                construct { Renamed(it[value]) }
            }
        val schema = DocumentSchema(mapOf("custom.literal" to nodeDefinition("inline", Children.Leaf, shape)))
        val renamed = BinaryLayout(entries, TransferLimits(1024, 1024), schema)
        val original = this.schema.buildDocument(SourceText("x")) { node("custom.literal", Span(0, 1), Text("other")) }
        val bytes = layout.writeFrame(original)
        val decoded = renamed.readFrame(bytes, "x")
        assertEquals(Renamed("other"), decoded.children.single().requirePayload<Renamed>())
        assertContentEquals(bytes, renamed.writeFrame(decoded))
    }

    @Test
    fun frameDecodingChecksParentRulesFromTheReceivingSchema() {
        val required =
            nodeDefinition(
                "structural",
                Children.Leaf,
                record(Text::literal, StringShape, ::Text),
                parents = listOf("container"),
            )
        val strict = DocumentSchema(mapOf("custom.literal" to required))
        val binary = BinaryLayout(entries, TransferLimits(1024, 1024), strict, sourceText)
        val span = Span(1, 2)
        val document = schema.buildDocument(SourceText("abc")) { node("custom.literal", span, Text("b")) }
        val frame = layout.writeFrame(document)

        val failure = assertFailsWith<ProtocolException> { binary.readFrame(frame, "abc") }
        val cause = assertIs<ValidationError>(failure.cause)
        assertEquals("$.children[0].kind", cause.path)
        assertEquals(listOf(0L), cause.nodePath)
        assertEquals(span, cause.span)
    }

    @Test
    fun processorsCheckForeignStructureBeforeHostAndNativeCalls() {
        val kind = "custom.literal"
        val permissive = nodeDefinition("inline", Children.Any, record(Text::literal, StringShape, ::Text))
        val foreign = DocumentSchema(mapOf(kind to permissive))
        val span = Span(0, 1)
        val source = SourceText("x")
        val invalid =
            foreign.buildDocument(source) {
                node(kind, span, Text("x")) {
                    node(kind, span, Text("x"))
                }
            }
        val valid = foreign.buildDocument(source) { node(kind, span, Text("x")) }
        val binding = RuntimeBinding(schema, entries, 1024, 1024)
        var hostCalls = 0
        var nativeCalls = 0
        val host =
            ast.map {
                hostCalls++
                it
            }
        val native = binding.output(JsonObject(emptyMap())) { _, _ -> Unit }

        binding.openRuntime().use { runtime ->
            val local = runtime.prepare(host) { fail("Host-only output opened a backend") }
            val mixed =
                runtime.prepare(combine(host, native) { document, _ -> document }) {
                    object : DocumentBackend {
                        override fun consume(document: ByteArray): ByteArray {
                            nativeCalls++
                            return replyFrame(results = "[null]")
                        }

                        override fun close() = Unit
                    }
                }

            for (processor in listOf(local, mixed)) {
                val failure = assertFailsWith<MarkdownException> { processor.process(invalid) }
                assertEquals("process", failure.operation)
                assertEquals(ErrorCode.INVALID_DOCUMENT, failure.error.code)
                assertEquals("$.records[0].children", failure.error.path)
                assertEquals(listOf(0L), failure.error.nodePath)
                assertEquals(span, failure.error.span)
            }

            assertEquals(0, hostCalls)
            assertEquals(0, nativeCalls)
            assertSame(valid, local.process(valid))
            assertSame(valid, mixed.process(valid))
            assertEquals(2, hostCalls)
            assertEquals(1, nativeCalls)
        }
    }

    @Test
    fun hostValidationUsesReceivingRolesAndParentsWithoutTransferLimits() {
        val kind = "custom.literal"
        val shape = record(Text::literal, StringShape, ::Text)
        val foreign = DocumentSchema(mapOf(kind to nodeDefinition("inline", Children.Any, shape)))
        val span = Span(0, 1)
        val document =
            foreign.buildDocument(SourceText("x")) {
                node(kind, span, Text("x")) {
                    node(kind, span, Text("x"))
                }
            }

        fun process(definition: NodeDefinition): Document {
            val binding = RuntimeBinding(DocumentSchema(mapOf(kind to definition)), entries, 8, 1024)
            return binding.openRuntime().use { runtime ->
                runtime.prepare(ast) { fail("Unexpected native transfer") }.process(document)
            }
        }

        val roles = Children.Roles(listOf("inline"), nonempty = false)
        assertSame(document, process(nodeDefinition("inline", roles, shape)))

        val wrongRole = assertFailsWith<MarkdownException> { process(nodeDefinition("block", roles, shape)) }
        assertEquals("$.records[0].children", wrongRole.error.path)

        val requiresParent = nodeDefinition("inline", Children.Any, shape, parents = listOf(kind))
        val missingParent = assertFailsWith<MarkdownException> { process(requiresParent) }
        assertEquals("$.records[0].kind", missingParent.error.path)
    }

    @Test
    fun sourceTextFlagRequiresExplicitOptInAndOneStringField() {
        val ordinary = BinaryLayout(entries, TransferLimits(1024, 1024), schema)
        val document = schema.buildDocument(SourceText("x")) { node("custom.literal", Span(0, 1), Text("x")) }
        assertEquals(0, Record.flags.read(ordinary.writeFrame(document), Header.SIZE))
        assertFailsWith<ProtocolException> { ordinary.readFrame(layout.writeFrame(document), "x") }
        assertFailsWith<IllegalArgumentException> {
            RuntimeBinding(schema, entries, 1024, 1024, sourceText.copy(kind = "missing"))
        }
        assertFailsWith<IllegalArgumentException> {
            RuntimeBinding(schema, entries, 1024, 1024, sourceText.copy(field = "typo"))
        }
        assertFailsWith<IllegalArgumentException> {
            RuntimeBinding(
                labels,
                Json.parseToJsonElement(labelLayout).jsonArray,
                1024,
                1024,
                sourceText = SourceTextLayout("label", "value"),
            )
        }
    }

    @Test
    fun layoutUsesCanonicalKindsEvenWhenDraftsAcceptAliases() {
        val kind = "custom.literal"
        val alias = "old.literal"
        val aliased =
            DocumentSchema(
                mapOf(kind to nodeDefinition<Text>("inline", Children.Leaf, record(Text::literal, StringShape, ::Text))),
                aliases = mapOf(alias to kind),
            )
        val legacy = Json.parseToJsonElement("""[["$alias",$shape]]""").jsonArray
        assertFailsWith<IllegalArgumentException> { BinaryLayout(legacy, TransferLimits(1024, 1024), aliased) }
        val binary = BinaryLayout(entries, TransferLimits(1024, 1024), aliased)
        val document = aliased.buildDocument(SourceText("x")) { node(alias, Span(0, 1), Text("x")) }
        val bytes = binary.writeFrame(document)
        val decoded = binary.readFrame(bytes, "x")
        assertEquals(kind, decoded.children.single().kind)
        assertContentEquals(bytes, binary.writeFrame(decoded))
    }

    @Test
    fun rejectsUnknownDuplicateAndIncompatibleKinds() {
        val mismatch = Json.parseToJsonElement("""[["custom.literal",{"object":[]}]]""").jsonArray
        val duplicate = kotlinx.serialization.json.JsonArray(entries + entries)
        assertFailsWith<IllegalArgumentException> { RuntimeBinding(schema, mismatch, 1024, 1024) }
        assertFailsWith<IllegalArgumentException> { RuntimeBinding(schema, duplicate, 1024, 1024) }
        assertFailsWith<IllegalArgumentException> {
            RuntimeBinding(DocumentSchema(emptyMap()), entries, 1024, 1024)
        }
    }

    private enum class Color { ZINC, AMBER }

    private open class Basic(
        val color: String,
    )

    private class Detailed(
        color: String,
        val underline: Boolean,
    ) : Basic(color)

    private data class Styled(
        val style: Basic,
    ) : Payload

    @Test
    fun choicePreservesDerivedFieldsRegardlessOfRegistrationOrder() {
        val basic = "basic" to record(Basic::color, StringShape, ::Basic)
        val detailed =
            "detailed" to
                record<Detailed> {
                    val color = field(Detailed::color, StringShape)
                    val underline = field(Detailed::underline, BooleanShape)
                    construct { Detailed(it[color], it[underline]) }
                }

        fun entries(discriminator: String) =
            Json
                .parseToJsonElement(
                    """
                    [["styled",{"object":[["style",{"choice":[
                      {"object":[["color","string"],["$discriminator",{"literal":"basic"}]]},
                      {"object":[["color","string"],["$discriminator",{"literal":"detailed"}],["underline","boolean"]]}
                    ]}]]}]]
                    """.trimIndent(),
                ).jsonArray

        val choices =
            listOf(
                "type" to Choice<Basic>(basic, detailed),
                "type" to Choice<Basic>(detailed, basic),
                "kind" to Choice<Basic>(detailed, basic, discriminator = "kind"),
            )

        for ((name, choice) in choices) {
            val shape = record(Styled::style, choice, ::Styled)
            val schema = DocumentSchema(mapOf("styled" to nodeDefinition("inline", Children.Leaf, shape)))
            val binary = BinaryLayout(entries(name), TransferLimits(1024, 1024), schema)
            val document =
                schema.buildDocument(SourceText("")) {
                    node("styled", Span(0, 0), Styled(Detailed("red", true)))
                }

            val decoded = binary.readFrame(binary.writeFrame(document), "")
            val style =
                assertIs<Detailed>(
                    decoded.children
                        .single()
                        .requirePayload<Styled>()
                        .style,
                )
            assertEquals("red", style.color)
            assertTrue(style.underline)

            assertFailsWith<ValidationError> {
                schema.buildDocument(SourceText("")) {
                    node("styled", Span(0, 0), Styled(object : Basic("red") {}))
                }
            }
        }
    }

    @Test
    fun choiceRequiresUniqueNonemptyTagsAndADiscriminator() {
        val basic = record(Basic::color, StringShape, ::Basic)
        assertFailsWith<IllegalArgumentException> { Choice("plain" to basic, discriminator = "") }
        assertFailsWith<IllegalArgumentException> { Choice("" to basic, discriminator = "kind") }
        assertFailsWith<IllegalArgumentException> { Choice("plain" to basic, "plain" to basic, discriminator = "kind") }

        val conflict = Choice("plain" to basic, discriminator = "color")
        assertFailsWith<IllegalArgumentException> { bindRecord(record(Styled::style, conflict, ::Styled)) }
    }

    private sealed interface Style {
        data class Weight(
            val value: Int,
        ) : Style

        data object Plain : Style
    }

    private data class Label(
        val style: Style,
        val colors: List<Color?>,
    ) : Payload

    private val labelDefinition =
        nodeDefinition<Label>(
            "inline",
            Children.Leaf,
            record<Label> {
                val style =
                    field(
                        Label::style,
                        Choice<Style>(
                            "weight" to record(Style.Weight::value, IntShape, Style::Weight),
                            "plain" to singleton(Style.Plain),
                        ),
                    )
                val color = Enumeration("zinc" to Color.ZINC, "amber" to Color.AMBER)
                val colors = field(Label::colors, ListShape(NullableShape(color)))
                construct { Label(it[style], it[colors]) }
            },
        )
    private val labels = DocumentSchema(mapOf("label" to labelDefinition))

    private val labelLayout =
        """
        [["label",{"object":[
          ["colors",{"array":{"nullable":{"variants":["amber","zinc"]}}}],
          ["style",{"choice":[
            {"object":[["type",{"literal":"plain"}]]},
            {"object":[["type",{"literal":"weight"}],["value","uint"]]}
          ]}]
        ]}]]
        """.trimIndent()

    @Test
    fun canonicalOrderIsIndependentOfKotlinDeclarationOrder() {
        val binary = BinaryLayout(Json.parseToJsonElement(labelLayout).jsonArray, TransferLimits(1024, 1024), labels)
        val label = Label(Style.Weight(127), listOf(Color.ZINC, null, Color.AMBER))
        val document = labels.buildDocument(SourceText("")) { node("label", Span(0, 0), label) }
        val frame = binary.writeFrame(document)
        val start = Header.SIZE + Record.SIZE
        // Three colors (present zinc, absent, present amber), then weight with its value.
        assertContentEquals(byteArrayOf(3, 1, 1, 0, 1, 0, 1, 127), frame.copyOfRange(start, frame.size))
        assertEquals(
            label,
            binary
                .readFrame(frame, "")
                .children
                .single()
                .payload,
        )
        for (index in listOf(2, 6)) {
            val invalid = frame.copyOf().also { it[start + index] = 2 }
            assertFailsWith<ProtocolException> { binary.readFrame(invalid, "") }
        }
    }

    @Test
    fun validatesNestedNamesTagsAndEnumOrderBeforeOpeningABackend() {
        for (mismatch in listOf(
            labelLayout.replace("colors", "color"),
            labelLayout.replace("weight", "width"),
            labelLayout.replace("weight", "plain"),
            labelLayout.replaceFirst("\"type\"", "\"kind\""),
            labelLayout.replaceFirst("""["type",{"literal":"plain"}]""", """["type",{"literal":"plain"}],["kind",{"literal":"x"}]"""),
            labelLayout.replace("\"amber\",\"zinc\"", "\"zinc\",\"amber\""),
            labelLayout.replace("uint", "float"),
        )) {
            assertFailsWith<IllegalArgumentException> {
                RuntimeBinding(labels, Json.parseToJsonElement(mismatch).jsonArray, 1024, 1024)
            }
        }
    }

    @Test
    fun rejectsForeignPayloadEvenWhenTheKindMatches() {
        val other = DocumentSchema(mapOf("custom.literal" to labelDefinition))
        val document = other.buildDocument(SourceText("")) { node("custom.literal", Span(0, 0), Label(Style.Plain, emptyList())) }
        val failure = assertFailsWith<MarkdownException> { layout.writeFrame(document) }
        assertIs<IllegalArgumentException>(failure.cause)

        val error = failure.error
        assertEquals(ErrorCode.INVALID_DOCUMENT, error.code)
        assertEquals("$.records[0].data", error.path)
        assertEquals(listOf(0L), error.nodePath)
    }

    @Test
    fun reportsTheTreePathAlongsideTheFlatRecordIndex() {
        val definition = nodeDefinition<Text>("inline", Children.Any, record(Text::literal, StringShape, ::Text))
        val schema = DocumentSchema(mapOf("custom.literal" to definition, "foreign" to definition))
        val span = Span(0, 0)
        val document =
            schema.buildDocument(SourceText("")) {
                node("custom.literal", span, Text(""))
                node("custom.literal", span, Text("")) {
                    node("custom.literal", span, Text(""))
                    node("foreign", span, Text(""))
                }
            }

        val error = assertFailsWith<MarkdownException> { layout.writeFrame(document) }.error
        assertEquals("$.records[3].kind", error.path)
        assertEquals(listOf(1L, 1L), error.nodePath)
        assertEquals(span, error.span)
    }

    private data object Flag

    private data class Flags(
        val flags: List<Flag>,
    ) : Payload

    @Test
    fun roundTripsZeroByteElementsAndBoundsTheirCount() {
        val shape = record(Flags::flags, ListShape(singleton(Flag)), ::Flags)
        val schema = DocumentSchema(mapOf("flags" to nodeDefinition("inline", Children.Leaf, shape)))
        val layout = Json.parseToJsonElement("""[["flags",{"object":[["flags",{"array":{"object":[]}}]]}]]""").jsonArray
        val binary = BinaryLayout(layout, TransferLimits(1024, 1024), schema)
        val data = Flags(listOf(Flag, Flag))
        val document = schema.buildDocument(SourceText("")) { node("flags", Span(0, 0), data) }
        val frame = binary.writeFrame(document)
        assertEquals(
            data,
            binary
                .readFrame(frame, "")
                .children
                .single()
                .payload,
        )
        val invalid = frame.dropLast(1).toByteArray() + byteArrayOf(-1, -1, -1, -1, 15)
        Header.payload.write(invalid, 5)
        assertFailsWith<ProtocolException> { binary.readFrame(invalid, "") }
    }
}
