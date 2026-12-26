package jp.traq.markdown.sdk

import jp.traq.markdown.core.Document
import jp.traq.markdown.core.Node
import jp.traq.markdown.sdk.internal.Handle
import jp.traq.markdown.sdk.spi.*

class SyntaxDocument internal constructor(
    document: Document,
    syntax: SyntaxRecords,
) : Document(document) {
    val detachedMarkers: List<SyntaxMarker> = syntax.detached
    private val records = syntax.nodes

    fun syntaxFor(node: Node): SourceSyntax? = records[indexOf(node)]
}

/** Each grammar serializes backend operations and owns its prepared parsers. */
class CompiledGrammar internal constructor(
    private val owner: RuntimeSession,
    private val handle: Handle<GrammarBackend>,
) : AutoCloseable {
    fun <T> withOutput(output: Output<T>): Parser<T> = withOperation("withOutput") { prepare(output) }

    private fun <T> prepare(output: Output<T>): Parser<T> {
        handle.checkOpen()
        val plan = OutputPlan(owner)
        val result = plan.prepare(output)
        val syntax = plan.syntax
        val options =
            if (plan.jobs.isEmpty()) {
                null
            } else {
                owner.binding.checkedInput(projectionOptions(plan.document, syntax, plan.jobs))
            }

        val parser =
            handle.child { grammar ->
                val backend = if (options == null) DocumentParser(grammar, syntax) else grammar.prepare(options)
                Execution(backend, plan, result)
            }

        return Parser(handle, parser)
    }

    override fun close() = handle.close()
}

private class DocumentParser(
    val grammar: GrammarBackend,
    val syntax: Boolean,
) : PreparedBackend {
    override fun parse(
        source: ByteArray,
        mode: ParseMode,
    ): ByteArray = if (syntax) grammar.parseWithSyntax(source, mode) else grammar.parse(source, mode)

    override fun close() = Unit
}

/** A close releases the plan while an in-flight call keeps its own host continuation. */
class Parser<T> internal constructor(
    private val grammar: Handle<GrammarBackend>,
    private val handle: Handle<Execution<T>>,
) : AutoCloseable {
    fun parse(source: String): T = parse(source, ParseMode.DOCUMENT)

    fun parseInline(source: String): T = parse(source, ParseMode.INLINE)

    private fun parse(
        source: String,
        mode: ParseMode,
    ): T {
        handle.checkOpen()
        val operation = if (mode == ParseMode.INLINE) "parseInline" else "parse"
        val finish =
            withOperation(operation) {
                val input = encodeSource(source)
                grammar.validated { handle.access { it.begin(input, source, mode) } }
            }

        // Host transformations own their failures, even when they invoke another parser.
        return finish()
    }

    override fun close() = handle.close()
}

internal class Execution<T>(
    private val backend: PreparedBackend,
    plan: OutputPlan,
    private val result: Slot<T>,
) : AutoCloseable {
    private val binding = plan.owner.binding
    private val size = plan.size
    private val document = plan.document
    private val syntax = plan.syntax
    private val decoders = plan.decoders.toList()
    private val steps = plan.steps.toList()
    private val backendOperation =
        when {
            decoders.isNotEmpty() -> "parsePrepared"
            syntax -> "parseWithSyntax"
            else -> "parse"
        }

    fun begin(
        input: ByteArray,
        source: String,
        mode: ParseMode,
    ): () -> T {
        val call = withOperation(backendOperation) { read(input, source, mode) }

        return {
            for (step in steps) {
                step(call)
            }

            result.read(call)
        }
    }

    private fun read(
        input: ByteArray,
        source: String,
        mode: ParseMode,
    ): Evaluation {
        val bytes = backend.parse(binding.checkedInput(input), mode)
        val codec = binding.codec
        val call = Evaluation(size)

        if (decoders.isEmpty()) {
            call.document = if (syntax) codec.decodeSyntax(bytes, source) else codec.decode(bytes, source)
        } else {
            val reply = codec.decodeProjection(bytes, source, document, decoders.size, syntax)
            call.document = reply.document

            decodeProtocol("projection results") {
                decoders.forEachIndexed { index, decode -> decode(call, reply.results[index], source) }
            }
        }

        return call
    }

    override fun close() = backend.close()
}
