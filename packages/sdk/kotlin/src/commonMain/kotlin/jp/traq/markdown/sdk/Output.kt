package jp.traq.markdown.sdk

import jp.traq.markdown.core.Document
import jp.traq.markdown.sdk.spi.DocumentConsumer
import jp.traq.markdown.sdk.spi.RuntimeBinding
import jp.traq.markdown.sdk.spi.RuntimeSession
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/** A reusable, typed computation over one parse. */
open class Output<T> internal constructor(
    internal val definition: Definition<T>,
) {
    protected constructor(output: Output<T>) : this(output.definition)

    fun <R> map(transform: (T) -> R): Output<R> =
        output { plan ->
            val input = plan.prepare(this)
            plan.host { values -> transform(input.read(values)) }
        }
}

class AstOutput internal constructor() :
    Output<Document>(
        output { plan ->
            plan.requireDocument(DocumentOutput.PLAIN)
            plan.host { checkNotNull(it.document) }
        },
    ) {
        fun withSyntax(): Output<SyntaxDocument> =
            output { plan ->
                plan.requireDocument(DocumentOutput.WITH_SYNTAX)
                plan.host { it.document as SyntaxDocument }
            }
    }

val ast = AstOutput()

fun <A, B, T> combine(
    first: Output<A>,
    second: Output<B>,
    assemble: (A, B) -> T,
): Output<T> =
    output { plan ->
        val a = plan.prepare(first)
        val b = plan.prepare(second)
        plan.host { values -> assemble(a.read(values), b.read(values)) }
    }

internal class Definition<T>(
    val prepare: (OutputPlan) -> Slot<T>,
)

private fun <T> output(prepare: (OutputPlan) -> Slot<T>) = Output(Definition(prepare))

internal class Evaluation(
    size: Int,
) {
    var document: Document? = null
    val values = arrayOfNulls<Any?>(size)
}

internal class Slot<T>(
    private val index: Int,
) {
    // The plan assigns one writer with the same T to each slot.
    @Suppress("UNCHECKED_CAST")
    fun read(call: Evaluation): T = call.values[index] as T
}

internal enum class DocumentOutput {
    OMIT,
    PLAIN,
    WITH_SYNTAX,
}

internal class OutputPlan(
    val owner: RuntimeSession,
) {
    private val slots = mutableMapOf<Definition<*>, Int>()
    val size: Int get() = slots.size
    var document = DocumentOutput.OMIT
        private set

    val syntax get() = document == DocumentOutput.WITH_SYNTAX

    val jobs = mutableListOf<JsonObject>()
    val decoders = mutableListOf<(Evaluation, JsonElement, String) -> Unit>()
    val steps = mutableListOf<(Evaluation) -> Unit>()

    fun requireDocument(output: DocumentOutput) {
        document = maxOf(document, output)
    }

    fun <T> prepare(output: Output<T>): Slot<T> {
        val key = output.definition
        slots[key]?.let { return Slot(it) }

        val slot = key.prepare(this)
        slots[key] = slots.size
        return slot
    }

    fun <T> host(compute: (Evaluation) -> T): Slot<T> {
        val index = size
        steps.add { it.values[index] = compute(it) }
        return Slot(index)
    }
}

internal fun <T> nativeOutput(
    binding: RuntimeBinding,
    consumer: DocumentConsumer?,
    request: JsonObject,
    decode: (JsonElement, String) -> T,
): Output<T> =
    output { plan ->
        require(binding === plan.owner.binding) { "Output belongs to another runtime binding" }

        if (consumer != null) {
            require(consumer.owner === plan.owner) { "Output belongs to another runtime" }
            consumer.handle.checkOpen()
        }

        val index = plan.size
        plan.jobs.add(request)
        plan.decoders.add { call, value, source -> call.values[index] = decode(value, source) }
        Slot(index)
    }
