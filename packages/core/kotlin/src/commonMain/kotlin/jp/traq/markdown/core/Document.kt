package jp.traq.markdown.core

import jp.traq.markdown.core.schema.NodeDefinition
import kotlin.reflect.KClass

interface Payload

/** A read-only subtree. Keeping a node does not retain its ancestors or the source. */
class Node internal constructor(
    val kind: String,
    val span: Span,
    internal val definition: NodeDefinition,
    private val storedPayload: Payload,
    internal val payloadBytes: Int,
    val children: List<Node>,
    internal val id: Int,
    internal val subtreeEnd: Int,
    internal val parentId: Int,
    internal val index: Int,
    internal val depth: Int,
) {
    /** Mutable payload fields belong to the caller. */
    val payload: Payload get() = definition.detachedPayload(storedPayload)

    @PublishedApi
    internal fun hasPayloadType(type: KClass<out Payload>): Boolean = type.isInstance(storedPayload)

    inline fun <reified T : Payload> payloadAs(): T? = if (hasPayloadType(T::class)) payload as? T else null

    inline fun <reified T : Payload> requirePayload(): T =
        payloadAs<T>() ?: throw ValidationError("$.data", "Payload type does not match $kind", span = span)
}

/** A node in source order. Root nodes have depth 1 and no parent. */
data class Visit(
    val node: Node,
    val parent: Node?,
    val index: Int,
    val depth: Int,
)

/** An immutable tree indexed by the parser's syntax order. */
open class Document private constructor(
    val sourceText: SourceText,
    val children: List<Node>,
    private val nodes: List<Node>,
    private val schema: DocumentSchema,
) {
    /** Subclasses attach facts to the same immutable node identities. */
    protected constructor(document: Document) : this(document.sourceText, document.children, document.nodes, document.schema)

    internal constructor(sourceText: SourceText, children: List<Node>, schema: DocumentSchema) : this(
        sourceText,
        children,
        buildList(children.lastOrNull()?.subtreeEnd ?: 0) {
            fun append(nodes: List<Node>) {
                for (i in nodes.indices) {
                    val node = nodes[i]
                    add(node)
                    append(node.children)
                }
            }
            append(children)
        },
        schema,
    )

    @jp.traq.markdown.core.spi.DocumentConstructionApi
    fun validateFor(schema: DocumentSchema) {
        if (this.schema !== schema) Snapshot(schema, sourceText).validate(children)
    }

    val nodeCount: Int get() = nodes.size
    val source: String get() = sourceText.text

    private fun member(node: Node): Node {
        require(nodes.getOrNull(node.id) === node) { "Node belongs to another document" }
        return node
    }

    /** Zero-based preorder position in this snapshot. Rejects nodes from other documents. */
    fun indexOf(node: Node): Int = member(node).id

    fun parentOf(node: Node): Node? = nodes.getOrNull(member(node).parentId)

    fun nextSiblingOf(node: Node): Node? = nodes.getOrNull(member(node).subtreeEnd)?.takeIf { it.parentId == node.parentId }

    fun slice(span: Span): String = sourceText.slice(span)

    fun walk(): Sequence<Visit> =
        nodes.asSequence().map { node ->
            Visit(node, nodes.getOrNull(node.parentId), node.index, node.depth)
        }
}
