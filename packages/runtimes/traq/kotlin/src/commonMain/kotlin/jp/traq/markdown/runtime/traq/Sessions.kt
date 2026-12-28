package jp.traq.markdown.runtime.traq

import jp.traq.markdown.runtime.traq.internal.Native
import jp.traq.markdown.runtime.traq.internal.nativeGrammar
import jp.traq.markdown.runtime.traq.internal.nativeProcessor
import jp.traq.markdown.sdk.CompiledGrammar
import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.Output
import jp.traq.markdown.sdk.Processor
import jp.traq.markdown.sdk.spi.RuntimeSession

fun createRuntime(): TraqRuntime = TraqRuntime(Native.binding.openRuntime())

inline fun <T> withRuntime(block: (TraqRuntime) -> T): T = createRuntime().use(block)

class TraqRuntime internal constructor(
    private val session: RuntimeSession,
) : AutoCloseable {
    fun compile(grammar: Grammar): CompiledGrammar = session.openGrammar { nativeGrammar(Native.binding.encodeGrammar(grammar)) }

    fun <T> prepare(output: Output<T>): Processor<T> = session.prepare(output, ::nativeProcessor)

    override fun close() = session.close()
}
