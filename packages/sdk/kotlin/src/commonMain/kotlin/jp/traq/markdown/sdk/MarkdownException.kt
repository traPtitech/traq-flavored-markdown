package jp.traq.markdown.sdk

class MarkdownException(
    val error: MarkdownError,
    val operation: String? = null,
    cause: Throwable? = null,
) : RuntimeException(error.message, cause) {
    init {
        if (error.code == ErrorCode.RESOURCE_LIMIT) {
            require(!error.resource.isNullOrEmpty() && error.limit != null) { "Expected resource and limit" }
        }
    }
}

internal fun resourceLimit(
    resource: String,
    limit: Int,
    actual: Long? = null,
): Nothing =
    throw MarkdownException(
        MarkdownError(
            code = ErrorCode.RESOURCE_LIMIT,
            message = "$resource limit exceeded",
            resource = resource,
            limit = limit.toLong(),
            actual = actual,
        ),
    )
