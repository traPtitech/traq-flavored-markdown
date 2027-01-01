package jp.traq.markdown.sdk

import jp.traq.markdown.core.Document
import jp.traq.markdown.sdk.spi.DocumentConsumer
import jp.traq.markdown.sdk.spi.DocumentMode
import jp.traq.markdown.sdk.spi.RuntimeBinding
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/** A reusable, typed computation over one parse. */
open class Output<T> internal constructor(
    internal val definition: Definition<T>,
) {
    protected constructor(output: Output<T>) : this(output.definition)

    fun <R> map(transform: (T) -> R): Output<R> =
        output(definition) { plan ->
            val input = plan.input(this)
            plan.host { values -> transform(input.read(values)) }
        }
}

class AstOutput internal constructor() :
    Output<Document>(
        output { plan ->
            plan.requireDocument(DocumentMode.PLAIN)
            plan.host { checkNotNull(it.document) }
        },
    ) {
        fun withSyntax(): Output<SyntaxDocument> =
            output { plan ->
                plan.requireDocument(DocumentMode.WITH_SYNTAX)
                plan.host { it.document as SyntaxDocument }
            }
    }

val ast = AstOutput()

fun <A, B, T> combine(
    first: Output<A>,
    second: Output<B>,
    assemble: (A, B) -> T,
): Output<T> =
    output(first.definition, second.definition) { plan ->
        val a = plan.input(first)
        val b = plan.input(second)
        plan.host { values -> assemble(a.read(values), b.read(values)) }
    }

internal class Definition<T>(
    val inputs: Array<out Definition<*>>,
    val prepare: (OutputPlan<*>) -> Slot<T>,
)

private fun <T> output(
    vararg inputs: Definition<*>,
    prepare: (OutputPlan<*>) -> Slot<T>,
) = Output(Definition(inputs, prepare))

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

        plan.native(request, decode)
    }
