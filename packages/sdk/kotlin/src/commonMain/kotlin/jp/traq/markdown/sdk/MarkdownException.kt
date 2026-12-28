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

internal inline fun <T> withOperation(
    operation: String,
    action: () -> T,
): T =
    try {
        action()
    } catch (failure: MarkdownException) {
        if (failure.operation == operation) throw failure
        throw MarkdownException(failure.error, operation, failure)
    } catch (failure: ProtocolException) {
        if (failure.operation == operation) throw failure
        throw ProtocolException(failure.message, failure, operation)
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
