@file:OptIn(SchemaIntrospectionApi::class)

import jp.traq.markdown.core.Node
import jp.traq.markdown.core.schema.*
import jp.traq.markdown.profile.traq.schema
import kotlinx.serialization.json.*

// Use the public typed payload so a decoder error cannot cancel out in a binary round trip.
internal fun Node.payloadSnapshot(): JsonObject = requireNotNull(schema.payloadShape(kind)).recordSnapshot(payload)

private fun <T : Any> RecordShape<T>.recordSnapshot(value: Any): JsonObject {
    require(accepts(value))

    @Suppress("UNCHECKED_CAST")
    val record = value as T

    return buildJsonObject {
        for (field in fields()) {
            put(field.name, field.shape.snapshot(field.property.get(record)))
        }
    }
}

private fun PayloadShape<*>.snapshot(value: Any?): JsonElement =
    when (this) {
        StringShape -> JsonPrimitive(value as String)
        BooleanShape -> JsonPrimitive(value as Boolean)
        IntShape, LongShape, DoubleShape -> JsonPrimitive(value as Number)
        is NullableShape<*> -> value?.let { inner.snapshot(it) } ?: JsonNull
        is ArrayShape<*, *> -> JsonArray((value as List<*>).map { element.snapshot(it) })
        is Enumeration<*> -> JsonPrimitive(entries().entries.single { it.value == value }.key)
        is RecordShape<*> -> recordSnapshot(requireNotNull(value))
        is Choice<*> -> choiceSnapshot(requireNotNull(value))
    }

private fun Choice<*>.choiceSnapshot(value: Any): JsonObject {
    val (tag, branch) = variants().entries.single { it.value.accepts(value) }

    return buildJsonObject {
        put(discriminator, tag)
        branch.recordSnapshot(value).forEach { (name, field) -> put(name, field) }
    }
}
