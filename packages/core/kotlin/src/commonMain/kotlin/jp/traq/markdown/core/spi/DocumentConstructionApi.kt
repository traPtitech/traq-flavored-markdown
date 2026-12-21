package jp.traq.markdown.core.spi

import jp.traq.markdown.core.Document
import jp.traq.markdown.core.DocumentBuilder
import jp.traq.markdown.core.DocumentSchema
import jp.traq.markdown.core.Snapshot
import jp.traq.markdown.core.SourceText

@RequiresOptIn(
    message = "Document construction is intended for codecs and runtime implementations.",
    level = RequiresOptIn.Level.ERROR,
)
@Retention(AnnotationRetention.BINARY)
@Target(AnnotationTarget.FUNCTION)
annotation class DocumentConstructionApi

/** Assemble a validated snapshot from decoded nodes in source order. */
@DocumentConstructionApi
fun DocumentSchema.buildDocument(
    source: SourceText,
    build: DocumentBuilder.() -> Unit,
): Document = Snapshot(this, source).build(build)
