package jp.traq.markdown.sdk

import jp.traq.markdown.fixtures.Mode
import jp.traq.markdown.fixtures.Options
import jp.traq.markdown.fixtures.RuleId
import jp.traq.markdown.plugins.`when`.ClassDelimiter
import jp.traq.markdown.plugins.`when`.ClassOptions
import jp.traq.markdown.plugins.`when`.Condition
import jp.traq.markdown.plugins.`when`.Event
import jp.traq.markdown.plugins.`when`.Match
import jp.traq.markdown.plugins.`when`.Notification
import jp.traq.markdown.plugins.`when`.Syntax
import jp.traq.markdown.plugins.`when`.schema
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ContractGenerationTest {
    @Test
    fun defaultsFollowAliasesAndNullableListItems() {
        val options = Json.decodeFromString<Options>("{}")

        assertEquals(RuleId(3), options.id)
        assertEquals(Mode.CONSTRUCTOR, options.`when`)
        assertTrue(options.`is`)
        assertNull(options.fallback)
        assertEquals(listOf("ok", null), options.labels)

        assertFailsWith<IllegalArgumentException> {
            Json.decodeFromString<Options>("""{"labels":["a","b","c"]}""")
        }
    }

    @Test
    fun serializationPreservesWireKeysAndEnumValues() {
        val json = """{"when":"toString","is":false}"""
        val options = Json.decodeFromString<Options>(json)

        assertEquals(Mode.TO_STRING, options.`when`)
        assertEquals(Json.parseToJsonElement(json), Json.parseToJsonElement(Json.encodeToString(options)))
    }

    @Test
    fun payloadAliasesUseTheDeclaringClassForUnionVariants() {
        val notification = Notification(Event.Open(1))

        assertTrue("notification" in schema)
        assertEquals(Event.Open(1), notification.event)
        assertFailsWith<IllegalArgumentException> { Event.Open(256) }
    }

    @Test
    fun keywordNamesWorkInPayloadsAndPluginFactories() {
        assertTrue("condition" in schema)
        assertFailsWith<IllegalArgumentException> { Condition(256, Match.CONSTRUCTOR) }

        val plugin = Syntax.`class`(ClassOptions(ClassDelimiter.QUESTION))
        assertEquals("when/class", plugin.name)
        assertEquals("question", plugin.variant)
    }
}
