package jp.traq.markdown.sdk

import jp.traq.markdown.fixtures.shared.Settings
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class ContractConformanceTest {
    @Serializable
    private data class Case(
        val name: String,
        val input: JsonObject,
        val expected: JsonObject?,
    )

    @Test
    fun sharedWireCases() {
        val resource = checkNotNull(javaClass.getResource("/contract-bindings.json"))
        val cases = Json.decodeFromString<List<Case>>(resource.readText())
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
