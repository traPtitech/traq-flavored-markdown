package jp.traq.markdown.runtime.traq

import jp.traq.markdown.runtime.traq.internal.Native
import jp.traq.markdown.runtime.traq.internal.nativeParser
import jp.traq.markdown.sdk.Grammar
import jp.traq.markdown.sdk.Parser
import jp.traq.markdown.sdk.spi.BackendSession
import jp.traq.markdown.sdk.spi.DocumentConsumer
import kotlin.jvm.JvmSynthetic

/** Reuse one parser built from [grammar] until [block] exits. */
inline fun <T> withParser(
    grammar: Grammar,
    block: Parser<Traq>.() -> T,
): T = openParser(grammar).use { it.value.block() }

/** Borrow an extractor for existing documents until [block] exits. */
inline fun <T> withMessageExtractor(
    origin: Origin = Origin(""),
    block: MessageExtractor.() -> T,
): T = openMessageExtractor(origin.value).use { MessageExtractor(it.value).block() }

/** Borrow a plain-text renderer for existing documents until [block] exits. */
inline fun <T> withPlainTextRenderer(
    origin: Origin = Origin(""),
    whitespace: WhitespacePolicy = WhitespacePolicy.COLLAPSE,
    block: PlainTextRenderer.() -> T,
): T = openRenderer(origin.value, whitespace).use { PlainTextRenderer(it.value).block() }

// Keep grammar selection and native implementation types out of inlined client code.
@PublishedApi
@JvmSynthetic
internal fun openParser(grammar: Grammar): BackendSession<Parser<Traq>> {
    val binding = Native.binding
    val configuration = binding.encodeGrammar(grammar)
    return binding.openParser { nativeParser(configuration) }
}

@PublishedApi
@JvmSynthetic
internal fun openMessageExtractor(origin: String): BackendSession<DocumentConsumer> =
    Native.binding.openConsumer { Native.extractor(origin) }

@PublishedApi
@JvmSynthetic
internal fun openRenderer(
    origin: String,
    whitespace: WhitespacePolicy,
): BackendSession<DocumentConsumer> = Native.binding.openConsumer { Native.renderer(origin, whitespace) }
