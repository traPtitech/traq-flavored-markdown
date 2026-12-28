package jp.traq.markdown.sdk.spi

import jp.traq.markdown.core.Document
import jp.traq.markdown.core.DocumentSchema
import jp.traq.markdown.sdk.*
import jp.traq.markdown.sdk.internal.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

@Serializable
@RuntimeImplementationApi
data class SourceTextLayout(
    val kind: String,
    val field: String,
)

/** Immutable contract shared across independent runtime sessions. */
@RuntimeImplementationApi
class RuntimeBinding(
    schema: DocumentSchema,
    layout: JsonArray,
    inputLimit: Int,
    outputLimit: Int,
    sourceText: SourceTextLayout? = null,
    catalog: GrammarCatalog? = null,
) {
    private val limits = TransferLimits(inputLimit, outputLimit)
    val codec = DocumentCodec(schema, layout, limits, sourceText)
    val catalog = catalog?.snapshot()

    fun checkedInput(bytes: ByteArray): ByteArray = limits.checkedInput(bytes)

    fun encodeGrammar(grammar: Grammar): ByteArray = checkedInput(encodeConfiguration(grammar))

    fun openRuntime(): RuntimeSession = RuntimeSession(this, limits)

    /** A stateless job usable in any runtime with this contract. */
    fun <T> output(
        request: JsonObject,
        decode: (JsonElement, String) -> T,
    ): Output<T> = nativeOutput(this, null, request, decode)
}

@RuntimeImplementationApi
class RuntimeSession internal constructor(
    internal val binding: RuntimeBinding,
    limits: TransferLimits,
) : AutoCloseable {
    private val owner = Handle(AutoCloseable {}, limits)

    fun openGrammar(open: () -> GrammarBackend): CompiledGrammar =
        withOperation("compile") { CompiledGrammar(this, owner.child { open() }) }

    fun openConsumer(open: () -> DocumentBackend): DocumentConsumer = DocumentConsumer(this, owner.child { open() })

    fun <T> prepare(
        output: Output<T>,
        open: (ByteArray) -> DocumentBackend,
    ): Processor<T> =
        withOperation("prepare") {
            owner.checkOpen()
            val plan = OutputPlan(this)
            val result = plan.prepare(output)
            val prepared = PreparedOutput(plan, result)

            val execution =
                owner.child {
                    val backend =
                        if (prepared.hasJobs) {
                            open(binding.checkedInput(projectionOptions(plan.jobs)))
                        } else {
                            null
                        }

                    DocumentExecution(backend, prepared)
                }

            Processor(execution)
        }

    override fun close() = owner.close()
}

@RuntimeImplementationApi
class DocumentConsumer internal constructor(
    internal val owner: RuntimeSession,
    internal val handle: Handle<DocumentBackend>,
) : AutoCloseable {
    fun consume(document: Document): ByteArray = consume(document) { it }

    /** The wire decoder runs under the consumer lock. */
    fun <T> consume(
        document: Document,
        decode: (ByteArray) -> T,
    ): T {
        handle.checkOpen()
        val frame = owner.binding.codec.encode(document)
        return handle.decode(frame, DocumentBackend::consume, decode)
    }

    fun <T> output(
        request: JsonObject,
        decode: (JsonElement, String) -> T,
    ): Output<T> = nativeOutput(owner.binding, this, request, decode)

    override fun close() = handle.close()
}

@RuntimeImplementationApi
enum class DocumentMode(
    internal val wireName: String,
) {
    OMIT("omit"),
    PLAIN("plain"),
    WITH_SYNTAX("withSyntax"),
}

@RuntimeImplementationApi
fun projectionOptions(
    jobs: List<JsonObject>,
    document: DocumentMode? = null,
): ByteArray {
    val request =
        buildJsonObject {
            if (document != null) put("document", document.wireName)
            put("jobs", JsonArray(jobs))
        }

    return encodeUtf8(request.toString(), "$.jobs")
}
