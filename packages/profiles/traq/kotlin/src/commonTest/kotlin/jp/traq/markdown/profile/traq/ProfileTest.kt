@file:OptIn(DocumentConstructionApi::class)

package jp.traq.markdown.profile.traq

import jp.traq.markdown.core.*
import jp.traq.markdown.core.spi.DocumentConstructionApi
import jp.traq.markdown.core.spi.buildDocument
import jp.traq.markdown.plugins.commonmark.*
import jp.traq.markdown.plugins.commonmark.Syntax.CORE
import jp.traq.markdown.plugins.extensions.*
import jp.traq.markdown.plugins.extensions.Syntax.MATH
import jp.traq.markdown.plugins.traq.*
import jp.traq.markdown.plugins.traq.Syntax
import jp.traq.markdown.plugins.traq.Syntax.STAMP
import kotlin.test.*

class ProfileTest {
    private fun node(
        kind: String,
        data: Payload,
        vararg children: DocumentBuilder.() -> Unit,
    ): DocumentBuilder.() -> Unit =
        {
            node(kind, Span(0, 0), data) {
                for (child in children) {
                    child()
                }
            }
        }

    private fun document(root: DocumentBuilder.() -> Unit) = schema.buildDocument(SourceText(""), root)

    @Test
    fun v1AndCustomGrammarsShareTheProfileOrder() {
        val spoiler = Syntax.spoiler()
        val bang = Syntax.spoiler(SpoilerOptions(delimiter = SpoilerDelimiter.BANG))
        assertNull(spoiler.variant)
        assertEquals("bang", bang.variant)

        assertEquals("traq/v1", v1.order)
        assertContains(v1.plugins, CORE)
        assertContains(v1.plugins, STAMP)
        assertContains(v1.plugins, bang)
        assertEquals(v1, v1.with(spoiler))
        assertEquals(v1, v1.without(MATH).with(MATH))

        val custom = grammarOf(MATH, CORE, spoiler)
        assertEquals(v1.order, custom.order)
        assertEquals(grammarOf(CORE, spoiler, MATH), custom)
        assertContains(custom.plugins, spoiler)
        assertEquals(grammarOf(bang, CORE, MATH, spoiler), custom.with(bang))
        assertEquals(custom, custom.with(bang).without(spoiler).with(spoiler))
    }

    @Test
    fun combinesCommonMarkAndTraqDefinitions() {
        val stamp = Stamp(StampEffects(SnapshotList.of(), StampSize.NONE), StampKind.Normal("x"), ":x:")
        val inline = node("traq.stamp", stamp)
        val paragraph = node("commonmark.paragraph", Paragraph, inline)
        val original = document(paragraph)
        assertEquals(
            stamp,
            original.children
                .single()
                .children
                .single()
                .requirePayload<Stamp>(),
        )
        assertFailsWith<ValidationError> { document(node("commonmark.blockquote", Blockquote, inline)) }
        assertFailsWith<ValidationError> { document(node("commonmark.paragraph", Paragraph, paragraph)) }
        assertFailsWith<ValidationError> { document(node("commonmark.paragraph", Paragraph, node("extensions.cell", Cell))) }
        assertFailsWith<ValidationError> { document(node("commonmark.text", Text(""), inline)) }
        assertFailsWith<IllegalArgumentException> { Heading(7) }
    }

    @Test
    fun validatesStringsInGeneratedStampVariants() {
        val effects = StampEffects(SnapshotList.of(), StampSize.NONE)
        for (kind in listOf(StampKind.Normal("\uD800"), StampKind.User("\uD800"))) {
            val stamp = Stamp(effects, kind, ":x:")
            val error = assertFailsWith<ValidationError> { document(node("traq.stamp", stamp)) }
            assertEquals(ValidationError.Code.INVALID_UTF8, error.code)
            assertEquals("$.children[0].data", error.path)
        }
    }

    @Test
    fun checksListItemsAndBlockContent() {
        val list = MarkdownList(ListKind.Bullet(BulletMarker.DASH), true)
        val paragraph = node("commonmark.paragraph", Paragraph)
        val item = node("commonmark.list_item", ListItem, paragraph)
        assertEquals(3, document(node("commonmark.list", list, item)).nodeCount)
        assertFailsWith<ValidationError> { document(node("commonmark.list", list)) }
        assertFailsWith<ValidationError> { document(node("commonmark.list", list, paragraph)) }
    }

    @Test
    fun checksTableSequenceAndColumnCount() {
        fun cell() = node("extensions.cell", Cell)

        fun header() = node("extensions.header_row", HeaderRow, cell())

        fun row() = node("extensions.row", Row, cell())

        fun table(vararg children: DocumentBuilder.() -> Unit) = node("extensions.table", Table(SnapshotList.of(null)), *children)
        val original = document(table(header(), row()))
        assertEquals(5, original.nodeCount)
        val error =
            assertFailsWith<ValidationError> {
                document(node("extensions.table", Table(SnapshotList.of(null, null)), header(), row()))
            }
        assertEquals("$.children[0].children", error.path)
        assertEquals(Span(0, 0), error.span)
        assertFailsWith<ValidationError> { document(table()) }
        assertFailsWith<ValidationError> { document(table(row())) }
        assertFailsWith<ValidationError> { document(table(header(), header())) }
        assertFailsWith<ValidationError> { document(table(header(), node("extensions.row", Row, cell(), cell()))) }
        assertFailsWith<ValidationError> { document(table(header(), node("extensions.row", Row, header()))) }
        assertFailsWith<ValidationError> { document(table(node("extensions.table_header_row", HeaderRow, cell()))) }
    }
}
