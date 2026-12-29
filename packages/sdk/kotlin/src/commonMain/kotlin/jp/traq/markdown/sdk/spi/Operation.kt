package jp.traq.markdown.sdk.spi

import jp.traq.markdown.core.ValidationError
import jp.traq.markdown.sdk.ErrorCode
import jp.traq.markdown.sdk.MarkdownError
import jp.traq.markdown.sdk.MarkdownException
import jp.traq.markdown.sdk.ProtocolException

/** Wrap runtime work before invoking application callbacks so their own failures retain their context. */
@RuntimeImplementationApi
inline fun <T> withOperation(
    operation: String,
    action: () -> T,
): T =
    try {
        action()
    } catch (failure: MarkdownException) {
        if (failure.operation == operation) throw failure
        throw MarkdownException(failure.error, operation, failure)
    } catch (failure: ValidationError) {
        throw failure.asMarkdownException(operation)
    } catch (failure: ProtocolException) {
        if (failure.operation == operation) throw failure
        throw ProtocolException(failure.message, failure, operation)
    }

@PublishedApi
internal fun ValidationError.asMarkdownException(operation: String? = null): MarkdownException {
    val errorCode =
        when (code) {
            ValidationError.Code.INVALID_DOCUMENT -> ErrorCode.INVALID_DOCUMENT
            ValidationError.Code.INVALID_EDIT -> ErrorCode.INVALID_EDIT
            ValidationError.Code.INVALID_UTF8 -> ErrorCode.INVALID_UTF8
            ValidationError.Code.RESOURCE_LIMIT -> ErrorCode.RESOURCE_LIMIT
        }

    return MarkdownException(
        MarkdownError(
            code = errorCode,
            message = message ?: "Invalid input",
            path = path,
            nodePath = nodePath,
            span = span,
            resource = resource,
            limit = limit,
            actual = actual,
        ),
        operation = operation,
        cause = this,
    )
}
