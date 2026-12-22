package jp.traq.markdown.sdk.spi

@RuntimeImplementationApi
enum class ParseMode { DOCUMENT, INLINE }

/**
 * One compiled grammar. The SDK serializes calls and closes the backend on scope exit.
 * Inputs are UTF-8. Return owned TFMB documents, TFMR replies for syntax, or encoded errors.
 */
@RuntimeImplementationApi
interface GrammarBackend : AutoCloseable {
    fun parse(
        source: ByteArray,
        mode: ParseMode,
    ): ByteArray

    fun parseWithSyntax(
        source: ByteArray,
        mode: ParseMode,
    ): ByteArray

    fun prepare(options: ByteArray): PreparedBackend = error("This backend only supports document outputs")
}

@RuntimeImplementationApi
interface PreparedBackend : AutoCloseable {
    fun parse(
        source: ByteArray,
        mode: ParseMode,
    ): ByteArray
}

/** One processor that accepts standalone TFMB documents and returns encoded replies. */
@RuntimeImplementationApi
interface DocumentBackend : AutoCloseable {
    fun consume(document: ByteArray): ByteArray
}
