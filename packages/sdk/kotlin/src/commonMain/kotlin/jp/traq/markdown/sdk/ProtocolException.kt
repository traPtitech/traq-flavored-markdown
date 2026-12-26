package jp.traq.markdown.sdk

/** The backend returned malformed data or implements an incompatible protocol. */
class ProtocolException(
    override val message: String,
    cause: Throwable? = null,
    val operation: String? = null,
) : RuntimeException(message, cause)
