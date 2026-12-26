package jp.traq.markdown.runtime.traq.internal

import jp.traq.markdown.runtime.traq.Jni
import jp.traq.markdown.sdk.spi.*

internal actual fun nativeContract() = Jni.checkedContract()

private fun <T : AutoCloseable> create(
    constructor: (LongArray) -> ByteArray,
    free: (Long) -> Unit,
    bind: (Long, () -> Unit) -> T,
): T {
    val out = LongArray(1)
    val reply = constructor(out)
    return created(out[0].takeUnless { it == 0L }, free, { reply }, bind)
}

private fun Long.parserCall(call: (Long, ByteArray, Boolean) -> ByteArray): ParserCall =
    { bytes, mode -> call(this, bytes, mode == ParseMode.INLINE) }

private fun Long.prepareParser(options: ByteArray): NativeParser =
    create({ Jni.prepareParser(this, options, it) }, Jni::freeParser) { handle, release ->
        NativeParser(handle.parserCall(Jni::parsePrepared), release)
    }

internal actual fun nativeGrammar(configuration: ByteArray?): NativeGrammar =
    create({ Jni.createGrammar(configuration, it) }, Jni::freeGrammar) { handle, release ->
        NativeGrammar(
            handle.parserCall(Jni::parse),
            handle.parserCall(Jni::parseWithSyntax),
            handle::prepareParser,
            release,
        )
    }

internal actual fun nativeProcessor(options: ByteArray): DocumentBackend =
    create({ Jni.createProcessor(options, it) }, Jni::freeProcessor) { handle, release ->
        NativeConsumer(release) { bytes -> Jni.process(handle, bytes) }
    }
