package jp.traq.markdown.sdk

import jp.traq.markdown.core.DocumentSchema
import jp.traq.markdown.core.SnapshotList
import jp.traq.markdown.sdk.spi.*
import kotlinx.serialization.json.*
import kotlin.test.*

class GrammarIdTest {
    @Test
    fun idsKeepTheirUnsignedWireRepresentation() {
        assertEquals("0", Json.encodeToString(CatalogGroupIndex(0)))
        assertEquals(CatalogPluginIndex(42), Json.decodeFromString<CatalogPluginIndex>("42"))
        assertEquals("4294967295", Json.encodeToString(CatalogRuleIndex(0xffffffffL)))
        assertFailsWith<IllegalArgumentException> { CatalogRuleIndex(-1) }
        assertFailsWith<IllegalArgumentException> { CatalogPluginIndex(0x100000000L) }
        assertFailsWith<IllegalArgumentException> { CatalogGroupIndex(-1) }
    }

    @Test
    fun catalogSnapshotOwnsVariantOrderAndRuleLists() {
        val variants = mutableListOf("example")
        val orders = mutableListOf("app/v1")
        val ids = mutableListOf(CatalogRuleIndex(1), CatalogRuleIndex(0))
        val rules = mutableListOf(RuleSpec("same", ParsePhase.BLOCK), RuleSpec("same", ParsePhase.INLINE))
        val catalog =
            GrammarCatalog(
                groups = SnapshotList.of(),
                orders = SnapshotList.copyOf(orders),
                pluginExports = SnapshotList.of(PluginExport("app", CatalogPluginIndex(0), "export", SnapshotList.copyOf(variants))),
                plugins = SnapshotList.of(PluginSpec(name = "internal", rules = SnapshotList.copyOf(ids))),
                rules = SnapshotList.copyOf(rules),
            )
        val binding =
            RuntimeBinding(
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
        assertSame(catalog, snapshot)
        assertEquals(listOf("app/v1"), snapshot.orders)
        assertEquals(listOf("example"), snapshot.pluginExports.single().variants)
        assertEquals(listOf(CatalogRuleIndex(1), CatalogRuleIndex(0)), snapshot.plugins.single().rules)
        assertEquals(listOf(ParsePhase.BLOCK, ParsePhase.INLINE), snapshot.rules.map { it.phase })
    }
}
