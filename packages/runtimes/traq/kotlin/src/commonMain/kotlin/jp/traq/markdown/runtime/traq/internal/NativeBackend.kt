package jp.traq.markdown.runtime.traq.internal

import jp.traq.markdown.sdk.spi.*

internal typealias ParserCall = (ByteArray, ParseMode) -> ByteArray

internal class NativeGrammar(
    private val parseCall: ParserCall,
    private val syntaxCall: ParserCall,
    private val prepareCall: (ByteArray) -> NativeParser,
    private val release: () -> Unit,
) : GrammarBackend {
    override fun parse(
        source: ByteArray,
        mode: ParseMode,
    ) = parseCall(source, mode)

    override fun parseWithSyntax(
        source: ByteArray,
        mode: ParseMode,
    ) = syntaxCall(source, mode)

    override fun prepare(options: ByteArray): NativeParser = prepareCall(options)

    override fun close() = release()
}

internal class NativeParser(
    private val parseCall: ParserCall,
    private val release: () -> Unit,
) : PreparedBackend {
    override fun parse(
        source: ByteArray,
        mode: ParseMode,
    ) = parseCall(source, mode)

    override fun close() = release()
}

internal class NativeConsumer(
    private val release: () -> Unit,
    private val call: (ByteArray) -> ByteArray,
) : DocumentBackend {
    override fun consume(document: ByteArray) = call(document)

    override fun close() = release()
}
