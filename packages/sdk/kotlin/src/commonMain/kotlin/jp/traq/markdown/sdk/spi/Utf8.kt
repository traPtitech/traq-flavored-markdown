package jp.traq.markdown.sdk.spi

import jp.traq.markdown.core.ValidationError
import jp.traq.markdown.core.documentLimits
import jp.traq.markdown.core.utf8ByteLength
import jp.traq.markdown.sdk.resourceLimit

/** Check the original source before JSON escaping can change its size. */
@RuntimeImplementationApi
fun validateSource(source: String) {
    val limit = documentLimits.sourceBytes
    if (source.length > limit) resourceLimit("source_bytes", limit)

    val length = source.utf8ByteLength("$.source")
    if (length > limit) resourceLimit("source_bytes", limit, length)
}

@RuntimeImplementationApi
fun encodeSource(source: String): ByteArray {
    val limit = documentLimits.sourceBytes
    if (source.length > limit) resourceLimit("source_bytes", limit)

    val bytes = encodeUtf8(source, "$.source")
    if (bytes.size > limit) resourceLimit("source_bytes", limit, bytes.size.toLong())

    return bytes
}

/** Encode a request without silently replacing isolated UTF-16 surrogates. */
@RuntimeImplementationApi
fun encodeUtf8(
    value: String,
    path: String,
): ByteArray =
    try {
        value.encodeToByteArray(throwOnInvalidSequence = true)
    } catch (error: CharacterCodingException) {
        throw ValidationError(path, "Invalid Unicode", ValidationError.Code.INVALID_UTF8, cause = error)
    }
