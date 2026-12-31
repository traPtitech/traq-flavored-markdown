package jp.traq.markdown.core

import jp.traq.markdown.core.schema.*
import kotlin.test.*

class SnapshotListTest {
    @Test
    fun capturesTheSourceOnceAndSharesExistingSnapshots() {
        val input = mutableListOf("a", "b")
        val snapshot = SnapshotList.copyOf(input)
        input[0] = "changed"
        input.clear()

        assertEquals(listOf("a", "b"), snapshot)
        assertSame(snapshot, SnapshotList.copyOf(snapshot))
        assertEquals(snapshot, SnapshotList(2) { if (it == 0) "a" else "b" })
    }

    @Test
    fun sharingStillChecksNestedValuesAndChargesTheirStorage() {
        val shape = SnapshotListShape(SnapshotListShape(NullableShape(StringShape)))
        val rows = SnapshotList.of(SnapshotList.of("日", null))
        val budget = PayloadBudget(6)

        assertSame(rows, shape.snapshot(rows, budget))
        assertEquals(0, budget.remaining)
        assertFailsWith<ValidationError> { shape.snapshot(rows, PayloadBudget(5)) }
        assertFailsWith<IllegalArgumentException> {
            SnapshotListShape(IntShape).snapshot(SnapshotList.of(-1), PayloadBudget(1))
        }
    }

    @Test
    fun rejectsElementsThatRequireDefensiveCopies() {
        assertFailsWith<IllegalArgumentException> { SnapshotListShape(ListShape(StringShape)) }
    }
}
