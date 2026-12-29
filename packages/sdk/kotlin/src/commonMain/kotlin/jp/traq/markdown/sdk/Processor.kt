package jp.traq.markdown.sdk

import jp.traq.markdown.core.Document
import jp.traq.markdown.sdk.internal.Handle
import jp.traq.markdown.sdk.spi.DocumentBackend
import jp.traq.markdown.sdk.spi.withOperation

/** A reusable output plan for an existing document. */
class Processor<T> internal constructor(
    private val handle: Handle<DocumentExecution<T>>,
) : AutoCloseable {
    fun process(document: Document): T {
        val finish =
            withOperation("process") {
                val output = handle.access { it.output }

                if (output.syntax && document !is SyntaxDocument) {
                    throw MarkdownException(MarkdownError(code = ErrorCode.MISSING_SYNTAX, message = "Output requires syntax"))
                }

                // A foreign schema can run application validation before the session lock.
                if (output.hasJobs) {
                    val binding = output.binding
                    val frame = binding.checkedInput(binding.codec.encode(document))

                    handle.validated { execution ->
                        output.decode(execution.consume(frame), document.source, document)
                    }
                } else {
                    val continuation = output.hostOnly(document)
                    handle.checkOpen()
                    continuation
                }
            }

        return finish()
    }

    override fun close() = handle.close()
}

internal class DocumentExecution<T>(
    private val backend: DocumentBackend?,
    val output: PreparedOutput<T>,
) : AutoCloseable {
    fun consume(frame: ByteArray): ByteArray = checkNotNull(backend).consume(frame)

    override fun close() {
        backend?.close()
    }
}
