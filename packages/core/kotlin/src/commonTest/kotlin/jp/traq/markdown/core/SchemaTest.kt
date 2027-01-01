@file:OptIn(DocumentConstructionApi::class)

package jp.traq.markdown.core

import jp.traq.markdown.core.schema.*
import jp.traq.markdown.core.spi.DocumentConstructionApi
import jp.traq.markdown.core.spi.buildDocument
import kotlin.test.*

class SchemaTest {
    data class Example(
        val label: String,
    ) : Payload

    private val schema =
        DocumentSchema(
            mapOf("example" to nodeDefinition<Example>("inline", Children.Leaf, record(Example::label, StringShape, ::Example))),
        )

    private fun document(vararg spans: Span) =
        schema.buildDocument(SourceText("😀a")) {
            for (span in spans) {
                node("example", span, Example("x"))
            }
        }

    @Test
    fun schemaRejectsEmptyNamesAndAmbiguousFieldsAtDeclaration() {
        val shape = record(Example::label, StringShape, ::Example)
        val definition = nodeDefinition("inline", Children.Leaf, shape)

        assertFailsWith<IllegalArgumentException> { DocumentSchema(mapOf("" to definition)) }
        assertFailsWith<IllegalArgumentException> { DocumentSchema(mapOf("example" to definition), mapOf("" to "example")) }
        assertFailsWith<IllegalArgumentException> { immutableRecord("", Example::label, StringShape, ::Example) }
        assertFailsWith<IllegalArgumentException> { Choice("example" to shape, discriminator = "") }
        assertFailsWith<IllegalArgumentException> { Choice("" to shape) }
        assertFailsWith<IllegalArgumentException> { Choice("example" to shape, "example" to shape) }
        assertFailsWith<IllegalArgumentException> { Choice("example" to shape, discriminator = "label") }
    }

    @Test
    fun rejectsImpossiblePlacementRulesBeforeBuildingDocuments() {
        val shape = record(Example::label, StringShape, ::Example)

        assertFailsWith<IllegalArgumentException> { nodeDefinition("", Children.Leaf, shape) }
        assertFailsWith<IllegalArgumentException> { nodeDefinition("inline", Children.Leaf, shape, parents = emptyList()) }
        assertFailsWith<IllegalArgumentException> { nodeDefinition("inline", Children.Leaf, shape, parents = listOf("")) }
        assertFailsWith<IllegalArgumentException> { nodeDefinition("block", Children.Roles(emptyList(), true), shape) }
        assertFailsWith<IllegalArgumentException> { nodeDefinition("block", Children.Types(listOf(""), false), shape) }
        assertFailsWith<IllegalArgumentException> { nodeDefinition("block", Children.Sequence(listOf(""), "row"), shape) }
        assertFailsWith<IllegalArgumentException> { nodeDefinition("block", Children.Any, shape, arity = { 1 }) }
    }

    @Test
    fun composedSchemasOwnTheirChildPoliciesAndResolveAliases() {
        val roles = mutableListOf("inline")
        val container = nodeDefinition<Example>("block", Children.Roles(roles, true), record(Example::label, StringShape, ::Example))
        val combined = schema + DocumentSchema(mapOf("box" to container), mapOf("old.box" to "box"))
        roles.clear()
        assertTrue("old.box" in combined)
        assertFalse("box" in schema)
        assertEquals("box", combined.canonicalKind("old.box"))
        val document =
            combined.buildDocument(SourceText("")) {
                node("old.box", Span(0, 0), Example("box")) {
                    node("example", Span(0, 0), Example("item"))
                }
            }

        assertEquals("box", document.children.single().kind)
    }

    @Test
    fun requiredParentsUseTheImmediateCanonicalKindAndReportTheChildSpan() {
        val parents = mutableListOf("header", "row")
        val shape = record(Example::label, StringShape, ::Example)
        val container = nodeDefinition("structural", Children.Any, shape)
        val cellDefinition = nodeDefinition("structural", Children.Leaf, shape, parents = parents)
        val table =
            DocumentSchema(
                mapOf("cell" to cellDefinition, "row" to container, "header" to container, "wrapper" to container),
                aliases = mapOf("old.row" to "row", "old.cell" to "cell"),
            )
        parents.clear()

        val outer = Span(0, 3)
        val inner = Span(1, 2)
        val text = SourceText("abc")

        fun DocumentBuilder.cell() = node("old.cell", inner, Example("cell"))

        for (name in listOf("header", "row", "old.row")) {
            val document =
                table.buildDocument(text) {
                    node(name, outer, Example(name)) { cell() }
                }
            val parent = document.children.single()
            assertEquals("cell", parent.children.single().kind)
        }

        fun checkFailure(
            path: String,
            span: Span,
            build: DocumentBuilder.() -> Unit,
        ) {
            val error = assertFailsWith<ValidationError> { table.buildDocument(text, build) }
            assertEquals(path, error.path)
            assertEquals(span, error.span)
        }

        checkFailure("$.children[0].kind", inner) { cell() }
        checkFailure("$.children[0].kind", outer) {
            node("unknown", outer, Example("unknown")) { cell() }
        }
        checkFailure("$.children[0].children[0].kind", inner) {
            node("wrapper", outer, Example("wrapper")) { cell() }
        }
        checkFailure("$.children[0].children[0].children[0].kind", inner) {
            node("row", outer, Example("row")) {
                node("wrapper", outer, Example("wrapper")) { cell() }
            }
        }
    }

    @Test
    fun handlesNestedListsAndOptionalStrings() {
        data class Grid(
            val rows: List<List<String?>?>,
        ) : Payload
        val rows = ListShape(NullableShape(ListShape(NullableShape(StringShape))))
        val grid =
            nodeDefinition<Grid>(
                "block",
                Children.Leaf,
                payload = record(Grid::rows, rows, ::Grid),
            )
        val grids = DocumentSchema(mapOf("grid" to grid))
        val cells = mutableListOf<String?>(null, "日")
        val input = Grid(listOf(null, cells))

        fun snapshot() = grids.buildDocument(SourceText("")) { node("grid", Span(0, 0), input) }
        val stored = snapshot().children.single()
        cells[1] = "\uD800"
        val first = stored.requirePayload<Grid>()
        val second = stored.requirePayload<Grid>()
        assertEquals(listOf(null, listOf(null, "日")), first.rows)
        assertNotSame(first.rows[1], second.rows[1])
        assertEquals(ValidationError.Code.INVALID_UTF8, assertFailsWith<ValidationError> { snapshot() }.code)
    }

    @Test
    fun countsEachListElementAndStringOncePerSnapshot() {
        data class Words(
            val items: List<String>,
        ) : Payload
        val words =
            nodeDefinition<Words>(
                "inline",
                Children.Leaf,
                payload = record(Words::items, ListShape(StringShape), ::Words),
            )
        val documentSchema = DocumentSchema(mapOf("words" to words))
        // Reuse one string so that the test exercises the logical byte limit with little heap usage.
        val chunk = "😀".repeat(1024)
        val chunkCost = 4096 + 1 // UTF-8 content and one list element.
        val items = List((documentLimits.payloadBytes - 1) / chunkCost) { chunk }
        val last = "x".repeat(documentLimits.payloadBytes - items.size * chunkCost - 1)

        fun build(suffix: String) =
            documentSchema.buildDocument(SourceText("")) {
                node("words", Span(0, 0), Words(items + suffix))
            }
        val stored = build(last).children.single().requirePayload<Words>()
        assertEquals(items.size + 1, stored.items.size)
        val error = assertFailsWith<ValidationError> { build(last + "x") }
        assertEquals("payload_bytes", error.resource)
        assertEquals(documentLimits.payloadBytes.toLong(), error.limit)
        assertNull(error.actual)
        assertContentEquals(listOf(0L), error.nodePath)
        assertEquals("$.children[0].data", error.path)
        assertEquals(Span(0, 0), error.span)
    }

    @Test
    fun ownsTypedNodesAndUsesByteBoundaries() {
        val parsed = document(Span(0, 4), Span(4, 5))
        assertEquals(Example("x"), parsed.children.first().payload)
        assertEquals("😀", parsed.slice(parsed.children.first().span))
        assertEquals("a", parsed.slice(parsed.children.last().span))
    }

    @Test
    fun rejectsInvalidSpansAndUnknownOrDuplicateDefinitions() {
        assertFailsWith<ValidationError> { document(Span(1, 4)) }
        assertFailsWith<ValidationError> { document(Span(0, 6)) }
        assertFailsWith<ValidationError> { document(Span(0, 5), Span(4, 5)) }
        assertFailsWith<IllegalArgumentException> { schema + schema }
        assertFailsWith<ValidationError> { schema.buildDocument(SourceText("")) { node("other", Span(0, 0), Example("x")) } }
    }

    @Test
    fun snapshotsDetachMutablePropertiesAndNestedRecords() {
        data class Badge(
            var label: String,
        ) : Payload

        data class Box(
            val badge: Badge,
        ) : Payload
        val badge = record(Badge::label, StringShape, ::Badge)
        val schema =
            DocumentSchema(
                mapOf(
                    "badge" to nodeDefinition("inline", Children.Leaf, badge),
                    "box" to nodeDefinition("inline", Children.Leaf, record(Box::badge, badge, ::Box)),
                ),
            )
        val input = Badge("one")
        val document =
            schema.buildDocument(SourceText("")) {
                node("badge", Span(0, 0), input)
                node("box", Span(0, 0), Box(input))
            }
        input.label = "\uD800"
        val (leaf, box) = document.children
        assertEquals(Badge("one"), leaf.payload)
        assertEquals(Box(Badge("one")), box.payload)
        leaf.requirePayload<Badge>().label = "two"
        box.requirePayload<Box>().badge.label = "three"
        assertEquals(Badge("one"), leaf.payload)
        assertEquals(Box(Badge("one")), box.payload)
    }

    @Test
    fun mutablePropertiesOverrideTheRecordSharingHint() {
        data class Label(
            var text: String,
        ) : Payload

        val shape = immutableRecord("text", Label::text, StringShape, ::Label)
        val schema = DocumentSchema(mapOf("label" to nodeDefinition("inline", Children.Leaf, shape)))
        val input = Label("before")
        val document = schema.buildDocument(SourceText("")) { node("label", Span(0, 0), input) }
        val node = document.children.single()

        input.text = "after"
        assertEquals(Label("before"), node.payload)

        node.requirePayload<Label>().text = "changed"
        assertEquals(Label("before"), node.payload)
    }

    @Test
    fun sharedPayloadShapesReuseValidationAndStillChargeTheReceiverBudget() {
        var copies = 0
        val shared =
            record(Example::label, StringShape) {
                copies++
                Example(it)
            }
        val definition = nodeDefinition("inline", Children.Leaf, shared)
        val original = DocumentSchema(mapOf("a" to definition, "b" to definition))
        val document =
            original.buildDocument(SourceText("")) {
                node("a", Span(0, 0), Example("日"))
                node("b", Span(0, 0), Example("x"))
            }

        copies = 0
        document.validateFor(original + DocumentSchema(emptyMap()))
        assertEquals(0, copies)

        val other = record(Example::label, StringShape, ::Example)
        val receiver = DocumentSchema(mapOf("a" to definition, "b" to nodeDefinition("inline", Children.Leaf, other)))
        val limits = documentLimits.copy(payloadBytes = 3)
        val error =
            assertFailsWith<ValidationError> {
                Snapshot(receiver, document.sourceText, limits).validate(document.children)
            }

        assertEquals("$.records[1].data", error.path)
        assertContentEquals(listOf(1L), error.nodePath)
        assertEquals("payload_bytes", error.resource)
    }

    @Test
    fun childSequenceRequiresPositiveArityEvenWithoutRows() {
        val shape = record(Example::label, StringShape, ::Example)
        val grid = nodeDefinition("block", Children.Sequence(emptyList(), "row"), shape, arity = { -1 })
        val schema = DocumentSchema(mapOf("grid" to grid))

        assertFailsWith<ValidationError> {
            schema.buildDocument(SourceText("")) { node("grid", Span(0, 0), Example("grid")) }
        }
    }

    @Test
    fun arityCannotRetainTheStoredPayload() {
        data class Grid(
            var width: Int,
        ) : Payload

        lateinit var captured: Grid

        val grid =
            nodeDefinition<Grid>(
                role = "block",
                children = Children.Sequence(emptyList(), "row"),
                payload = record(Grid::width, IntShape, ::Grid),
                arity = {
                    captured = it
                    it.width
                },
            )

        val schema = DocumentSchema(mapOf("grid" to grid))
        val document =
            schema.buildDocument(SourceText("")) {
                node("grid", Span(0, 0), Grid(1))
            }

        captured.width = -1
        assertEquals(Grid(1), document.children.single().payload)

        document.validateFor(schema + DocumentSchema(emptyMap()))
        assertEquals(1, captured.width)
        captured.width = -1
        assertEquals(Grid(1), document.children.single().payload)
    }

    private enum class Color { RED, BLUE }

    private data class Swatch(
        val colors: List<Color?>,
        val index: Int = 0,
        val rgb: Long = 0,
        val alpha: Double = 1.0,
    ) : Payload

    @Test
    fun rejectsUnregisteredEnumValuesAndInvalidNumbersAtConstruction() {
        val shape =
            record<Swatch>(immutable = true) {
                val colors = field(Swatch::colors, ListShape(NullableShape(Enumeration("red" to Color.RED))))
                val index = field(Swatch::index, IntShape)
                val rgb = field(Swatch::rgb, LongShape)
                val alpha = field(Swatch::alpha, DoubleShape)
                construct { Swatch(it[colors], it[index], it[rgb], it[alpha]) }
            }
        val schema = DocumentSchema(mapOf("swatch" to nodeDefinition("inline", Children.Leaf, shape)))
        val valid = Swatch(listOf(null, Color.RED), Int.MAX_VALUE, 0xffffffffL)

        fun build(data: Swatch) = schema.buildDocument(SourceText("")) { node("swatch", Span(0, 0), data) }
        assertEquals(valid, build(valid).children.single().payload)
        for (invalid in listOf(
            valid.copy(colors = listOf(Color.BLUE)),
            valid.copy(index = -1),
            valid.copy(rgb = -1),
            valid.copy(rgb = 0x100000000L),
            valid.copy(alpha = Double.NaN),
            valid.copy(alpha = Double.POSITIVE_INFINITY),
        )) {
            assertEquals("$.children[0].data", assertFailsWith<ValidationError> { build(invalid) }.path)
        }
    }
}
