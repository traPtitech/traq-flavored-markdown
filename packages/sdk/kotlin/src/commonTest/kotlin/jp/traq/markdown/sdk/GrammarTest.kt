package jp.traq.markdown.sdk

import kotlinx.serialization.json.Json
import kotlin.test.*

class GrammarTest {
    @Test
    fun rejectsMalformedUnicodeKeys() {
        val invalid = "\uD800"
        assertFailsWith<IllegalArgumentException> { Grammar.of(invalid) }
        assertFailsWith<IllegalArgumentException> { Plugin(invalid) }
        assertFailsWith<IllegalArgumentException> { Plugin("test", invalid) }
        assertEquals("😀", Grammar.of("😀", Plugin("😀")).order)
    }

    private val core = Plugin("example/core")
    private val feature = Plugin("example/feature")
    private val first = feature.copy(variant = "first")
    private val second = feature.copy(variant = "second")

    @Test
    fun validatesKeysAndPreservesVariantsWhenChangingOrder() {
        val base = Grammar.of("base", core, first)
        assertEquals(Grammar.of("other", core, first), base.withOrder("other"))
        assertEquals("base", base.order)

        assertFailsWith<IllegalArgumentException> { Plugin("") }
        assertFailsWith<IllegalArgumentException> { feature.copy(variant = "") }
        assertFailsWith<IllegalArgumentException> { Grammar.of("", core) }
        assertFailsWith<IllegalArgumentException> { base.withOrder("") }
    }

    @Test
    fun selectionIsImmutableAndIndependentOfArgumentOrder() {
        val grammar = Grammar.of("example/v1", feature, core, first, core, first)
        val reversed = Grammar.of("example/v1", first, core, feature)

        assertEquals(grammar, reversed)
        assertEquals(grammar.hashCode(), reversed.hashCode())
        assertNotEquals(grammar, Grammar.of("example/v2", first, core))
        val snapshot = grammar.plugins
        assertEquals(listOf(core, first), snapshot)
        if (snapshot is MutableList<*>) assertFails { snapshot.clear() }

        assertFailsWith<IllegalArgumentException> { Grammar.of("example/v1", first, feature, second) }
        assertFailsWith<IllegalArgumentException> { Grammar.of("example/v1", second, first) }
    }

    @Test
    fun explicitReplacementAndRemovalHaveDifferentVariantSemantics() {
        val original = Grammar.of("example/v1", core, first)
        assertEquals(original, original.with(feature))
        assertEquals(original, original.with(first))
        assertEquals(listOf(core, second), original.with(second).plugins)

        val removed = original.without(feature)
        assertEquals(listOf(core), removed.plugins)
        assertEquals(removed, removed.without(feature))
        assertEquals(listOf(core, feature), removed.with(feature).plugins)
        assertEquals(original, removed.with(first))
        assertEquals(listOf(core, first), original.plugins)
    }

    @Test
    fun wireSelectionUsesSortedPluginNamesAndOmitsUnspecifiedVariants() {
        val grammar = Grammar.of("example/v1", first, feature, core)
        val encoded = testBinding.encodeGrammar(grammar)
        val expected =
            Json.parseToJsonElement(
                """{"order":"example/v1","plugins":[{"plugin":"example/core"},{"plugin":"example/feature","variant":"first"}]}""",
            )

        assertEquals(expected, Json.parseToJsonElement(encoded.decodeToString()))
        assertContentEquals(encoded, testBinding.encodeGrammar(Grammar.of("example/v1", core, first)))
    }
}
