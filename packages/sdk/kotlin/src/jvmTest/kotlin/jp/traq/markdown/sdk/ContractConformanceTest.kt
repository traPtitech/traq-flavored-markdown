package jp.traq.markdown.sdk

import jp.traq.markdown.fixtures.payload.schema
import jp.traq.markdown.fixtures.shared.Settings
import jp.traq.markdown.sdk.internal.BinaryLayout
import jp.traq.markdown.sdk.internal.TransferLimits
import jp.traq.markdown.sdk.internal.readFrame
import jp.traq.markdown.sdk.internal.writeFrame
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class ContractConformanceTest {
    @Serializable
    private data class Case(
        val name: String,
        val input: JsonObject,
        val expected: JsonObject?,
        val tfmb: List<Int>? = null,
    )

    private fun resource(name: String) = checkNotNull(javaClass.getResource("/$name.json")).readText()

    private val cases = Json.decodeFromString<List<Case>>(resource("contract-bindings"))

    @Test
    fun sharedTfmbFrames() {
        val contract = Json.parseToJsonElement(resource("contract-schema")).jsonObject
        val documentContract = contract.getValue("document").jsonObject
        val entries = documentContract.getValue("payloadLayout").jsonArray
        val layout = BinaryLayout(entries, TransferLimits(4096, 4096), schema)

        for ((name, _, expected, tfmb) in cases) {
            val bytes = tfmb?.map { it.toByte() }?.toByteArray() ?: continue

            if (expected == null) {
                assertFailsWith<ProtocolException>(name) { layout.readFrame(bytes, "x") }

                continue
            }

            val document = layout.readFrame(bytes, "x")
            assertContentEquals(bytes, layout.writeFrame(document), name)
        }
    }

    @Test
    fun sharedWireCases() {
        val expanded = Json { encodeDefaults = true }

        for ((name, input, expected) in cases) {
            if (expected == null) {
                assertFailsWith<IllegalArgumentException>(name) {
                    Json.decodeFromString<Settings>(input.toString())
                }

                continue
            }

            val settings = Json.decodeFromString<Settings>(input.toString())
            val wire = Json.encodeToString(settings)
            val decoded = Json.decodeFromString<Settings>(wire)

            assertEquals(settings, decoded, name)
            assertEquals(expected, Json.parseToJsonElement(expanded.encodeToString(decoded)), name)
        }
    }
}
