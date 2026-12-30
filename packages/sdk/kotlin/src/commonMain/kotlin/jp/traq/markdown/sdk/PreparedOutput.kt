package jp.traq.markdown.sdk

import jp.traq.markdown.core.Document
import jp.traq.markdown.sdk.spi.DocumentMode
import jp.traq.markdown.sdk.spi.decodeProtocol

/** Retain just the evaluation steps, independent of the original consumer handles. */
internal class PreparedOutput<T>(
    plan: OutputPlan<T>,
    private val result: Slot<T>,
) {
    val binding = plan.owner.binding
    val syntax = plan.syntax
    private val document = plan.document
    private val size = plan.size
    private val decoders = plan.decoders.toList()
    private val steps = plan.steps.toList()
    val hasJobs get() = decoders.isNotEmpty()

    fun decode(
        bytes: ByteArray,
        source: String,
        existing: Document? = null,
    ): () -> T {
        val codec = binding.codec
        val call = Evaluation(size)

        if (hasJobs) {
            val reply =
                codec.decodeProjection(
                    bytes,
                    source,
                    existing == null && document != DocumentMode.OMIT,
                    decoders.size,
                    existing == null && syntax,
                )

            call.document = existing ?: reply.document

            decodeProtocol("projection results") {
                decoders.forEachIndexed { index, decode -> decode(call, reply.results[index], source) }
            }
        } else {
            call.document = if (syntax) codec.decodeSyntax(bytes, source) else codec.decode(bytes, source)
        }

        return continuation(call)
    }

    fun hostOnly(existing: Document): () -> T {
        binding.codec.validate(existing)
        return continuation(Evaluation(size).also { it.document = existing })
    }

    // Host transformations can reenter the runtime after the native reply is owned.
    private fun continuation(call: Evaluation): () -> T =
        {
            for (step in steps) {
                step(call)
            }

            result.read(call)
        }
}
