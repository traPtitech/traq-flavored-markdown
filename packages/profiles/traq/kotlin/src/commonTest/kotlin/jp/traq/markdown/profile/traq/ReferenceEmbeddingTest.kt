package jp.traq.markdown.profile.traq

import jp.traq.markdown.core.SourceText
import jp.traq.markdown.core.Span
import jp.traq.markdown.plugins.traq.ReferenceKind
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class ReferenceEmbeddingTest {
    @Test
    fun rejectsOutOfOrderCandidatesBeforeAnyLookup() {
        val first = ReferenceEmbeddingCandidate(Span(0, 2), ReferenceKind.USER, "a", "@a")
        val second = ReferenceEmbeddingCandidate(Span(3, 5), ReferenceKind.USER, "b", "@b")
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
        val candidates =
            listOf(
                ReferenceEmbeddingCandidate(Span(0, 5), ReferenceKind.USER, "a日", "@a日"),
                ReferenceEmbeddingCandidate(Span(0, 5), ReferenceKind.GROUP, "a日", "@a日"),
                ReferenceEmbeddingCandidate(Span(0, 2), ReferenceKind.USER, "a", "@a"),
            )
        val plan = ReferenceEmbeddingPlan(SourceText("@a日"), candidates)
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
