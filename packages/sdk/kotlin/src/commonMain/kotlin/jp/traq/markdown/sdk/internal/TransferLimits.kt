package jp.traq.markdown.sdk.internal

import jp.traq.markdown.sdk.ProtocolException
import jp.traq.markdown.sdk.resourceLimit

internal class TransferLimits(
    val input: Int,
    private val output: Int,
) {
    init {
        require(input > 0 && output > 0)
    }

    fun checkedInput(bytes: ByteArray): ByteArray {
        if (bytes.size > input) resourceLimit("input_bytes", input, bytes.size.toLong())
        return bytes
    }

    fun checkedOutput(bytes: ByteArray): ByteArray {
        if (bytes.size > output) throw ProtocolException("Reply exceeds output limit")
        return bytes
    }
}
