package jp.traq.markdown.profile.traq

import jp.traq.markdown.core.SourceText
import jp.traq.markdown.plugins.traq.ReferenceKind
import jp.traq.markdown.sdk.spi.RuntimeImplementationApi
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

@OptIn(RuntimeImplementationApi::class)
class ReferenceEmbeddingTest {
    @Test
    fun ownsRunsAndTriesShorterPrefixesOnDemand() {
        val kinds = mutableListOf(ReferenceKind.USER, ReferenceKind.GROUP)
        val prefixes = mutableListOf(ReferenceEmbeddingPrefix(3, 2, "ab", kinds))
        val plan = bindReferenceEmbedding(SourceText("@ab"), listOf(ReferenceEmbeddingTarget(0, "@ab", prefixes)))
        kinds.clear()
        prefixes.clear()

        val tried = mutableListOf<String>()
        val result =
            plan.apply { _, name ->
                tried.add(name)
                "00000000-0000-0000-0000-000000000001".takeIf { name == "a" }
            }

        assertEquals(listOf("ab", "ab", "a"), tried)
        assertEquals("""!{"type":"user","raw":"@a","id":"00000000-0000-0000-0000-000000000001"}b""", result)
        assertEquals(listOf("@ab", "@ab", "@a", "@a"), plan.candidates.map { it.raw })
    }

    @Test
    fun rejectsOutOfOrderCandidatesBeforeAnyLookup() {
        val kinds = listOf(ReferenceKind.USER)
        val first = ReferenceEmbeddingTarget(0, "@a", listOf(ReferenceEmbeddingPrefix(2, 1, "a", kinds)))
        val second = ReferenceEmbeddingTarget(3, "@b", listOf(ReferenceEmbeddingPrefix(5, 1, "b", kinds)))
        var calls = 0

        assertFailsWith<IllegalStateException> {
            ReferenceEmbeddingPlan(SourceText("@a @b"), listOf(second, first)).apply { _, _ ->
                calls++
                "id"
            }
        }

        assertEquals(0, calls)
    }

    @Test
    fun triesAlternativesInOrderUntilOneSucceeds() {
        val prefixes =
            listOf(
                ReferenceEmbeddingPrefix(5, 1, "a日", listOf(ReferenceKind.USER, ReferenceKind.GROUP)),
                ReferenceEmbeddingPrefix(2, 1, "a", listOf(ReferenceKind.USER)),
            )
        val plan = bindReferenceEmbedding(SourceText("@a日"), listOf(ReferenceEmbeddingTarget(0, "@a日", prefixes)))
        val tried = mutableListOf<ReferenceKind>()

        assertFailsWith<IllegalArgumentException> {
            plan.apply { _, _ -> "invalid" }
        }

        val result =
            plan.apply { kind, _ ->
                tried.add(kind)
                if (kind == ReferenceKind.GROUP) "00000000-0000-0000-0000-000000000001" else null
            }

        assertEquals("""!{"type":"group","raw":"@a日","id":"00000000-0000-0000-0000-000000000001"}""", result)
        assertEquals(listOf(ReferenceKind.USER, ReferenceKind.GROUP), tried)
    }
}
