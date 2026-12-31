@file:OptIn(DocumentConstructionApi::class)

import jp.traq.markdown.core.*
import jp.traq.markdown.core.schema.Children
import jp.traq.markdown.core.schema.nodeDefinition
import jp.traq.markdown.core.schema.singleton
import jp.traq.markdown.core.spi.DocumentConstructionApi
import jp.traq.markdown.core.spi.buildDocument
import jp.traq.markdown.plugins.commonmark.*
import jp.traq.markdown.plugins.extensions.*
import jp.traq.markdown.profile.traq.schema
import kotlinx.serialization.json.*
import kotlin.test.Test
import kotlin.test.assertFailsWith

class DocumentStructureTest {
    private data object Wrapper : Payload

    // A permissive wrapper exposes the child's own parent constraint.
    private val fixtureSchema =
        schema + DocumentSchema(mapOf("custom.wrapper" to nodeDefinition("opaque", Children.Any, singleton(Wrapper))))

    @Test
    fun sharedDocumentStructure() {
        val file = requireNotNull(javaClass.getResource("/document-structure.json"))

        for (entry in Json.parseToJsonElement(file.readText()).jsonArray) {
            val case = entry.jsonObject
            val document = case.getValue("document").jsonObject
            val source = SourceText(document.getValue("source").jsonPrimitive.content)

            fun build() = fixtureSchema.buildDocument(source) { appendChildren(document) }

            if (case.getValue("valid").jsonPrimitive.boolean) {
                build()
            } else {
                assertFailsWith<IllegalArgumentException>(case.getValue("name").jsonPrimitive.content) { build() }
            }
        }
    }

    private fun DocumentBuilder.appendChildren(parent: JsonObject) {
        for (entry in parent["children"]?.jsonArray.orEmpty()) {
            val child = entry.jsonObject
            val kind = child.getValue("kind").jsonPrimitive.content
            val range = child.getValue("span").jsonObject
            val span = Span(range.getValue("start").jsonPrimitive.int, range.getValue("end").jsonPrimitive.int)
            val payload = payload(kind, child.getValue("data").jsonObject)
            node(kind, span, payload) { appendChildren(child) }
        }
    }

    private fun payload(
        kind: String,
        data: JsonObject,
    ): Payload =
        when (kind) {
            "commonmark.text" -> Text(data.getValue("value").jsonPrimitive.content)
            "commonmark.paragraph" -> Paragraph
            "commonmark.heading" -> Heading(data.getValue("level").jsonPrimitive.int)
            "commonmark.list_item" -> ListItem
            "commonmark.list" -> bulletList(data)
            "extensions.table" -> table(data)
            "extensions.header_row" -> HeaderRow
            "extensions.row" -> Row
            "extensions.cell" -> Cell
            "custom.wrapper" -> Wrapper
            else -> error("Unhandled fixture node $kind")
        }

    private fun bulletList(data: JsonObject): MarkdownList {
        val list = data.getValue("kind").jsonObject
        check(list.getValue("type").jsonPrimitive.content == "bullet" && list.getValue("marker").jsonPrimitive.content == "-")
        return MarkdownList(ListKind.Bullet(BulletMarker.DASH), data.getValue("tight").jsonPrimitive.boolean)
    }

    private fun table(data: JsonObject): Table {
        val alignments = data.getValue("alignments").jsonArray
        val values =
            SnapshotList(alignments.size) { index ->
                alignments[index].jsonPrimitive.contentOrNull?.let { Alignment.valueOf(it.uppercase()) }
            }

        return Table(values)
    }
}
