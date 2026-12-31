package jp.traq.markdown.core

import jp.traq.markdown.core.schema.*
import kotlinx.serialization.json.*
import kotlin.test.*

class DocumentLimitsTest {
    private data class Data(
        val value: String,
    ) : Payload

    private val schema =
        DocumentSchema(
            mapOf("node" to nodeDefinition<Data>("opaque", Children.Any, record(Data::value, StringShape, ::Data))),
        )

    private fun JsonObject.int(name: String) = getValue(name).jsonPrimitive.int

    private fun JsonObject.span(): Span {
        val span = getValue("span").jsonObject
        return Span(span.int("start"), span.int("end"))
    }

    private fun DocumentBuilder.appendChildren(parent: JsonObject) {
        for (entry in parent["children"]?.jsonArray.orEmpty()) {
            val child = entry.jsonObject
            val data =
                Data(
                    child
                        .getValue("data")
                        .jsonObject
                        .getValue("value")
                        .jsonPrimitive.content,
                )

            node(child.getValue("kind").jsonPrimitive.content, child.span(), data) { appendChildren(child) }
        }
    }

    @Test
    fun sharedDocumentLimits() {
        val file = requireNotNull(javaClass.getResource("/document-limits.json"))
        val fixture = Json.parseToJsonElement(file.readText()).jsonObject
        val document = fixture.getValue("document").jsonObject
        val source = SourceText(document.getValue("source").jsonPrimitive.content)
        val usage = fixture.getValue("usage").jsonObject
        val exact = DocumentLimits(usage.int("sourceBytes"), usage.int("payloadBytes"), usage.int("nodes"), usage.int("depth"))

        fun build(limits: DocumentLimits) = Snapshot(schema, source, limits).build { appendChildren(document) }

        assertEquals(exact.nodes, build(exact).nodeCount)

        for (entry in fixture.getValue("failures").jsonArray) {
            val failure = entry.jsonObject
            val resource = failure.getValue("resource").jsonPrimitive.content
            val limit = failure.int("limit")
            val reduced =
                when (resource) {
                    "source_bytes" -> exact.copy(sourceBytes = limit)
                    "payload_bytes" -> exact.copy(payloadBytes = limit)
                    "nodes" -> exact.copy(nodes = limit)
                    "depth" -> exact.copy(depth = limit)
                    else -> error("Unknown resource $resource")
                }

            val error = assertFailsWith<ValidationError> { build(reduced) }
            val location = (failure["incremental"] ?: failure["location"])?.jsonObject
            val actual = if (resource == "payload_bytes") null else failure.int("actual").toLong()
            assertEquals(ValidationError.Code.RESOURCE_LIMIT, error.code)
            assertEquals(resource, error.resource)
            assertEquals(limit.toLong(), error.limit)
            assertEquals(actual, error.actual)
            assertContentEquals(location?.getValue("nodePath")?.jsonArray?.map { it.jsonPrimitive.long }, error.nodePath)
            assertEquals(location?.span(), error.span)
        }
    }
}
