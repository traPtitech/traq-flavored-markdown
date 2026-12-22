package jp.traq.markdown.sdk

import jp.traq.markdown.core.DocumentSchema
import jp.traq.markdown.sdk.spi.*
import kotlinx.serialization.json.*
import kotlin.test.*

class GrammarIdTest {
    @Test
    fun idsKeepTheirUnsignedWireRepresentation() {
        assertEquals("0", Json.encodeToString(GroupId(0)))
        assertEquals(PluginId(42), Json.decodeFromString<PluginId>("42"))
        assertEquals("4294967295", Json.encodeToString(RuleId(0xffffffffL)))
        assertFailsWith<IllegalArgumentException> { RuleId(-1) }
        assertFailsWith<IllegalArgumentException> { PluginId(0x100000000L) }
        assertFailsWith<IllegalArgumentException> { GroupId(-1) }
    }

    @Test
    fun catalogSnapshotOwnsVariantOrderAndRuleLists() {
        val variants = mutableListOf("example")
        val orders = mutableListOf("app/v1")
        val ids = mutableListOf(RuleId(1), RuleId(0))
        val rules = mutableListOf(RuleSpec("same", ParsePhase.BLOCK), RuleSpec("same", ParsePhase.INLINE))
        val catalog =
            GrammarCatalog(
                groups = emptyList(),
                orders = orders,
                pluginExports = listOf(PluginExport("app", PluginId(0), "export", variants)),
                plugins = listOf(PluginSpec(name = "internal", rules = ids)),
                rules = rules,
            )
        val binding =
            RuntimeBinding<TestRuntime, TestBackend>(
                DocumentSchema(emptyMap()),
                JsonArray(emptyList()),
                1024,
                1024,
                catalog = catalog,
            )
        ids.clear()
        rules.clear()
        orders.clear()
        variants.clear()

        val snapshot = assertNotNull(binding.catalog)
        assertEquals(listOf("app/v1"), snapshot.orders)
        assertEquals(listOf("example"), snapshot.pluginExports.single().variants)
        assertEquals(listOf(RuleId(1), RuleId(0)), snapshot.plugins.single().rules)
        assertEquals(listOf(ParsePhase.BLOCK, ParsePhase.INLINE), snapshot.rules.map { it.phase })
    }
}
