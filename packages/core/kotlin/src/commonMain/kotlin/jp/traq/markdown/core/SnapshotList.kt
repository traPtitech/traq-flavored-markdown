package jp.traq.markdown.core

/** Owns its list structure. Generated contracts also use immutable element types. */
class SnapshotList<out T> private constructor(
    private val elements: List<T>,
) : AbstractList<T>(),
    RandomAccess {
    constructor(size: Int, init: (Int) -> T) : this(List(size, init))

    override val size: Int get() = elements.size

    override fun get(index: Int): T = elements[index]

    companion object {
        fun <T> copyOf(values: List<T>): SnapshotList<T> = if (values is SnapshotList<T>) values else SnapshotList(values.toList())

        fun <T> of(vararg values: T): SnapshotList<T> = SnapshotList(values.toList())
    }
}
