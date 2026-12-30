package jp.traq.markdown.sdk

import jp.traq.markdown.core.Document
import jp.traq.markdown.core.Node

class SyntaxDocument internal constructor(
    document: Document,
    syntax: SyntaxRecords,
) : Document(document) {
    val detachedMarkers: List<SyntaxMarker> = syntax.detached
    private val records = syntax.nodes

    fun syntaxFor(node: Node): SourceSyntax? = records[indexOf(node)]
}
