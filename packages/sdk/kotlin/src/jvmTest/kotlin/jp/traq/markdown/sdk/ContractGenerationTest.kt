package jp.traq.markdown.sdk

import jp.traq.markdown.core.SnapshotList
import jp.traq.markdown.fixtures.Batch
import jp.traq.markdown.fixtures.Mode
import jp.traq.markdown.fixtures.Options
import jp.traq.markdown.fixtures.Rating
import jp.traq.markdown.fixtures.RuleId
import jp.traq.markdown.fixtures.Score
import jp.traq.markdown.fixtures.Scores
import jp.traq.markdown.fixtures.Weight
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
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

class ContractGenerationTest {
    @Test
    fun constrainedListsOwnTheirContentsAfterConstruction() {
        val values = mutableListOf(Score(1))
        val scores = Scores(SnapshotList.copyOf(values))
        values.addAll(listOf(Score(2), Score(3)))

        assertEquals("[1]", Json.encodeToString(scores))
        assertSame(scores.value, SnapshotList.copyOf(scores.value))

        val decoded = Json.decodeFromString<Scores>("[1]")
        assertEquals(scores, decoded)
        val items: List<*> = decoded.value
        assertFalse(items is MutableList<*>)
        assertFailsWith<IllegalArgumentException> { Scores(SnapshotList.copyOf(values)) }
    }

    @Test
    fun standaloneConstraintsPreserveWireValuesAndValidateOnDecode() {
        assertEquals(Weight(1e20), Json.decodeFromString<Weight>("1e20"))
        assertFailsWith<IllegalArgumentException> { Weight(Double.NaN) }
        assertFailsWith<IllegalArgumentException> { Json.decodeFromString<Weight>("1e21") }

        assertEquals(Score(6), Json.decodeFromString<Score>("6"))
        assertEquals("[0,6]", Json.encodeToString(Scores(SnapshotList.of(Score(0), Score(6)))))
        assertFailsWith<IllegalArgumentException> { Score(7) }
        assertFailsWith<IllegalArgumentException> { Json.decodeFromString<Score>("7") }
        assertFailsWith<IllegalArgumentException> { Json.decodeFromString<Scores>("[0,1,2]") }
        assertFailsWith<IllegalArgumentException> { Json.decodeFromString<Scores>("[0,7]") }
    }

    @Test
    fun explicitNullOverridesTheNullableRootDefault() {
        val json = """{"rating":null}"""
        val decoded = Json.decodeFromString<Batch>(json)

        assertEquals(Rating(1), Json.decodeFromString<Batch>("{}").rating)
        assertEquals(Rating(null), decoded.rating)
        assertEquals(json, Json.encodeToString(decoded))
        assertFailsWith<IllegalArgumentException> { Json.decodeFromString<Batch>("""{"rating":7}""") }
    }

    @Test
    fun nestedAliasesValidateDefaultedArraysAndNullableElements() {
        val batch = Json.decodeFromString<Batch>("{}")
        assertEquals(Scores(SnapshotList.of(Score(0), Score(6))), batch.scores)
        assertEquals(listOf("ok", null), batch.tags)
        assertEquals(listOf("日😀", null), Json.decodeFromString<Batch>("""{"tags":["日😀",null]}""").tags)
        assertEquals(emptyList(), Json.decodeFromString<Batch>("""{"tags":[]}""").tags)

        for (tags in listOf("null", """[""]""", """["日😀字"]""", "[null,null,null]")) {
            assertFailsWith<IllegalArgumentException> {
                Json.decodeFromString<Batch>("""{"tags":$tags}""")
            }
        }
    }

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
