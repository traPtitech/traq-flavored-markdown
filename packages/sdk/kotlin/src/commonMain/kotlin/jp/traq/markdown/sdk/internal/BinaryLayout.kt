@file:OptIn(SchemaIntrospectionApi::class)

package jp.traq.markdown.sdk.internal

import jp.traq.markdown.core.DocumentSchema
import jp.traq.markdown.core.Payload
import jp.traq.markdown.core.schema.SchemaIntrospectionApi
import jp.traq.markdown.core.schema.StringShape
import jp.traq.markdown.sdk.spi.SourceTextLayout
import kotlinx.serialization.json.*

/** Bind runtime kind IDs to the schema's typed fields once, before opening a session. */
internal class BinaryLayout(
    layout: JsonArray,
    val limits: TransferLimits,
    val schema: DocumentSchema,
    sourceText: SourceTextLayout? = null,
) {
    init {
        require(layout.size <= MAX_LAYOUT_KINDS)
    }

    internal val kinds =
        layout.map { entry ->
            val pair = entry.jsonArray
            require(pair.size == 2 && pair[0].jsonPrimitive.isString)
            val name = pair[0].jsonPrimitive.content
            require(name.isNotEmpty()) { "Empty TFMB kind" }
            require(schema.canonicalKind(name) == name) { "TFMB layout requires a canonical node kind: $name" }
            val shape = requireNotNull(schema.payloadShape(name)) { "Unknown TFMB kind: $name" }
            val format = bindRecord<Payload>(shape)
            require(format.layout == pair[1]) { "Incompatible TFMB layout for $name" }

            if (name == sourceText?.kind) {
                val field = shape.fields().singleOrNull()
                require(field?.shape == StringShape && field.name == sourceText.field) {
                    "TFMB source text requires a single matching string field"
                }
            }

            name to format
        }
    internal val ids = kinds.mapIndexed { i, (name, _) -> name to i }.toMap()
    val sourceTextId = sourceText?.kind?.let { requireNotNull(ids[it]) { "Unknown TFMB source text kind: $it" } }

    init {
        require(ids.size == kinds.size) { "Duplicate TFMB kind" }
    }
}
