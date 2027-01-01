@file:OptIn(DocumentConstructionApi::class)

package jp.traq.markdown.core

import jp.traq.markdown.core.schema.*
import jp.traq.markdown.core.spi.DocumentConstructionApi
import jp.traq.markdown.core.spi.buildDocument
import kotlin.test.*

class DocumentTest {
    data class Labels(
        val items: List<String>,
    ) : Payload

    data object Group : Payload

    private val schema =
        DocumentSchema(
            mapOf(
                "labels" to
                    nodeDefinition<Labels>(
                        "inline",
                        Children.Leaf,
                        payload = record(Labels::items, ListShape(StringShape), ::Labels),
                    ),
                "group" to nodeDefinition<Group>("block", Children.Any, singleton(Group)),
            ),
            aliases = mapOf("old" to "labels"),
        )

    private fun DocumentBuilder.group(children: (DocumentBuilder.() -> Unit)? = null) = node("group", Span(0, 0), Group, children)

    @Test
    fun checksSourceBytesBeforeBuildingNodes() {
        val exact = "é".repeat(documentLimits.sourceBytes / 2)
        assertEquals(exact, schema.buildDocument(SourceText(exact)) {}.source)

        val error =
            assertFailsWith<ValidationError> {
                schema.buildDocument(SourceText(exact + "x")) { fail("Unexpected node construction") }
            }

        assertEquals(ValidationError.Code.RESOURCE_LIMIT, error.code)
        assertEquals("source_bytes", error.resource)
        assertEquals("$.source", error.path)
        assertEquals(documentLimits.sourceBytes.toLong(), error.limit)
        assertEquals(documentLimits.sourceBytes + 1L, error.actual)
        assertNull(error.nodePath)
    }

    @Test
    fun typedLookupOnlyCopiesMatchingPayloads() {
        var copies = 0
        val counted =
            record(Labels::items, ListShape(StringShape)) { items ->
                copies++
                Labels(items)
            }

        val local = DocumentSchema(mapOf("labels" to nodeDefinition<Labels>("inline", Children.Leaf, counted)))
        val document =
            local.buildDocument(SourceText("a")) {
                node("labels", Span(0, 1), Labels(listOf("a")))
            }

        val leaf = document.children.single()
        val initial = copies

        assertNull(leaf.payloadAs<Group>())
        assertFailsWith<ValidationError> { leaf.requirePayload<Group>() }
        assertEquals(initial, copies)

        val labels = assertNotNull(leaf.payloadAs<Labels>())
        val base = leaf.requirePayload<Payload>() as Labels

        assertEquals(initial + 2, copies)
        assertEquals(labels, base)
        assertNotSame(labels.items, base.items)
    }

    @Test
    fun buildsAndValidatesNestedNodesInSourceOrder() {
        val items = mutableListOf("a")
        val labels = Labels(items)
        val span = Span(0, 1)
        val document =
            schema.buildDocument(SourceText("ab")) {
                node("group", span, Group) { node("old", span, labels) }
                node("group", Span(1, 2), Group)
            }
        items.clear()
        val leaf =
            document.children
                .first()
                .children
                .single()
        assertEquals(Labels(listOf("a")), leaf.payload)
        assertNotSame(leaf.requirePayload<Labels>().items, leaf.requirePayload<Labels>().items)
        assertNull(leaf.payloadAs<Group>())
        assertEquals("$.data", assertFailsWith<ValidationError> { leaf.requirePayload<Group>() }.path)
        assertEquals("labels", leaf.kind)
        assertSame(document.children.last(), document.nextSiblingOf(document.children.first()))
        val error =
            assertFailsWith<ValidationError> {
                schema.buildDocument(SourceText("ab")) {
                    node("group", span, Group) { node("group", Span(1, 2), Group) }
                }
            }
        assertEquals("$.children[0].children[0].span", error.path)
        assertContentEquals(listOf(0L, 0L), error.nodePath)
    }

    @Test
    fun builderRejectsReentryAndUseAfterCompletion() {
        val span = Span(0, 0)
        lateinit var outer: DocumentBuilder
        val document =
            schema.buildDocument(SourceText("")) {
                outer = this
                node("group", span, Group) {
                    assertFailsWith<IllegalStateException> { outer.node("group", span, Group) }
                }
            }
        assertFailsWith<IllegalStateException> { outer.node("group", span, Group) }
        assertEquals(1, document.nodeCount)
    }

    @Test
    fun walksInSyntaxOrderWithOriginalParentsAndSiblingIndices() {
        fun build() =
            schema.buildDocument(SourceText("")) {
                group {
                    group { group() }
                    group()
                }
                group()
            }

        val document = build()
        val visits = document.walk().toList()
        assertEquals(document.nodeCount, visits.size)
        assertEquals(listOf(1, 2, 3, 2, 1), visits.map { it.depth })
        assertEquals(listOf(0, 0, 0, 1, 1), visits.map { it.index })
        assertNull(visits.first().parent)
        assertSame(document.children.first(), visits[3].parent)
        assertSame(visits[1].node, visits[2].parent)
        assertNull(visits.last().parent)
        visits.forEachIndexed { index, visit ->
            assertEquals(index, document.indexOf(visit.node))
            assertSame(visit.parent, document.parentOf(visit.node))
            val siblings = visit.parent?.children ?: document.children
            assertSame(visit.node, siblings[visit.index])
            assertSame(siblings.getOrNull(visit.index + 1), document.nextSiblingOf(visit.node))
        }
        val rebuilt = build()
        assertEquals(visits.map { it.node.kind }, rebuilt.walk().map { it.node.kind }.toList())
        val first = document.children.first()
        assertFailsWith<IllegalArgumentException> { rebuilt.indexOf(first) }
        assertFailsWith<IllegalArgumentException> { rebuilt.parentOf(first) }
        assertFailsWith<IllegalArgumentException> { rebuilt.nextSiblingOf(first) }
        assertSame(document.children, document.children)
        assertSame(first.children, document.children.first().children)
    }

    @Test
    fun rejectsMismatchedPayloadsAndSurfacesValidationPaths() {
        fun failure(build: DocumentBuilder.() -> Unit) = assertFailsWith<ValidationError> { schema.buildDocument(SourceText("日"), build) }

        val labels = Labels(emptyList())
        val span = Span(0, 3)
        assertEquals("$.children[0].data", failure { node("group", span, labels) }.path)
        assertEquals("$.children[0].kind", failure { node("unknown", span, labels) }.path)

        val invalid = failure { node("labels", Span(0, 1), labels) }
        assertEquals(ValidationError.Code.INVALID_DOCUMENT, invalid.code)
        assertEquals("$.children[0].span", invalid.path)
        assertEquals(Span(0, 1), invalid.span)
        assertEquals("$.children[0].children", failure { node("labels", span, labels) { group() } }.path)

        val unicode = failure { node("labels", span, Labels(listOf("\uD800"))) }
        assertEquals(ValidationError.Code.INVALID_UTF8, unicode.code)
        assertEquals("$.children[0].data", unicode.path)

        val nested =
            failure {
                group()
                group {
                    group()
                    group()
                    node("unknown", Span(0, 0), Group)
                }
            }
        assertEquals("$.children[1].children[2].kind", nested.path)
        assertContentEquals(listOf(1L, 2L), nested.nodePath)
    }

    @Test
    fun boundsDepthAndNodeCountDuringConstruction() {
        fun DocumentBuilder.nested(depth: Int) {
            group {
                if (depth > 1) nested(depth - 1)
            }
        }

        fun build(depth: Int) = schema.buildDocument(SourceText("")) { nested(depth) }

        assertEquals(documentLimits.depth, build(documentLimits.depth).nodeCount)
        val depth = assertFailsWith<ValidationError> { build(documentLimits.depth + 1) }
        assertEquals("depth", depth.resource)
        assertEquals(documentLimits.depth.toLong(), depth.limit)
        assertEquals(documentLimits.depth + 1L, depth.actual)
        assertContentEquals(List(documentLimits.depth + 1) { 0L }, depth.nodePath)

        val error =
            assertFailsWith<ValidationError> {
                schema.buildDocument(SourceText("")) {
                    repeat(documentLimits.nodes + 1) { group() }
                }
            }
        assertEquals("nodes", error.resource)
        assertEquals(documentLimits.nodes.toLong(), error.limit)
        assertEquals(documentLimits.nodes + 1L, error.actual)
        assertContentEquals(listOf(documentLimits.nodes.toLong()), error.nodePath)
    }
}
