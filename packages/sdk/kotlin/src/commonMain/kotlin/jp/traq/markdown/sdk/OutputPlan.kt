package jp.traq.markdown.sdk

import jp.traq.markdown.core.Document
import jp.traq.markdown.sdk.spi.DocumentMode
import jp.traq.markdown.sdk.spi.RuntimeSession
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

internal class Evaluation(
    size: Int,
) {
    var document: Document? = null
    val values = arrayOfNulls<Any?>(size)
}

internal class Slot<T>(
    val index: Int,
) {
    // A slot keeps the writer's type through its last reader.
    @Suppress("UNCHECKED_CAST")
    fun read(call: Evaluation): T = call.values[index] as T
}

internal class OutputPlan<T>(
    val owner: RuntimeSession,
    output: Output<T>,
) {
    private class Allocation {
        var readers = 0
        var index = -1
    }

    private val order = linkedMapOf<Definition<*>, Allocation>()
    private val available = ArrayDeque<Int>()
    var size = 0
        private set
    var document = DocumentMode.OMIT
        private set

    val syntax get() = document == DocumentMode.WITH_SYNTAX
    val jobs = mutableListOf<JsonObject>()
    val decoders = mutableListOf<(Evaluation, JsonElement, String) -> Unit>()
    val steps = mutableListOf<(Evaluation) -> Unit>()

    val prepared: PreparedOutput<T>

    init {
        val pending = ArrayDeque<Definition<*>>()
        pending.addLast(output.definition)

        // Schedule each definition once, visiting its inputs from left to right.
        while (pending.isNotEmpty()) {
            val current = pending.last()
            val next = current.inputs.firstOrNull { it !in order }
            if (next != null) {
                pending.addLast(next)
                continue
            }

            pending.removeLast()

            for (input in current.inputs) {
                order.getValue(input).readers++
            }

            order[current] = Allocation()
        }

        for ((definition, allocation) in order) {
            allocation.index = definition.prepare(this).index
        }

        prepared = PreparedOutput(this, Slot(order.getValue(output.definition).index))
    }

    fun requireDocument(output: DocumentMode) {
        document = maxOf(document, output)
    }

    fun <R> input(output: Output<R>): Slot<R> {
        val allocation = order.getValue(output.definition)
        if (--allocation.readers == 0) available.addLast(allocation.index)

        return Slot(allocation.index)
    }

    fun <R> host(compute: (Evaluation) -> R): Slot<R> {
        val index = available.removeLastOrNull() ?: size++
        steps.add { it.values[index] = compute(it) }
        return Slot(index)
    }

    fun <R> native(
        request: JsonObject,
        decode: (JsonElement, String) -> R,
    ): Slot<R> {
        // All projections are decoded before the first host step runs.
        val index = size++
        jobs.add(request)
        decoders.add { call, value, source -> call.values[index] = decode(value, source) }
        return Slot(index)
    }
}
