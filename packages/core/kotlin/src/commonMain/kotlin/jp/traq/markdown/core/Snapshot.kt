package jp.traq.markdown.core

import jp.traq.markdown.core.schema.*

@DslMarker
annotation class DocumentDsl

/** Append siblings in source order. Each child block builds one subtree. */
@DocumentDsl
sealed interface DocumentBuilder {
    fun node(
        kind: String,
        span: Span,
        payload: Payload,
        children: (DocumentBuilder.() -> Unit)? = null,
    )
}

/** Build a validated snapshot in source order. */
fun DocumentSchema.buildDocument(
    source: SourceText,
    build: DocumentBuilder.() -> Unit,
): Document = Snapshot(this, source).build(build)

private class Snapshot(
    private val schema: DocumentSchema,
    private val source: SourceText,
) {
    private val budget = PayloadBudget()
    private var size = 0

    fun build(roots: DocumentBuilder.() -> Unit): Document =
        Document(source, siblings(-1, Span(0, source.byteLength), 1, "$.children", roots))

    private fun siblings(
        parent: Int,
        bounds: Span,
        depth: Int,
        path: String,
        append: DocumentBuilder.() -> Unit,
    ): List<Node> {
        val nodes =
            buildList {
                val siblings = Siblings(parent, bounds, depth, path, this)
                try {
                    siblings.append()
                    siblings.finish()
                } finally {
                    siblings.close()
                }
            }
        // A single root or inline child need not retain the builder's spare capacity.
        return if (nodes.size == 1) listOf(nodes[0]) else nodes
    }

    private inner class Siblings(
        private val parent: Int,
        private val bounds: Span,
        private val depth: Int,
        private val path: String,
        private val nodes: MutableList<Node>,
    ) : DocumentBuilder {
        private var active = true
        private var previous = bounds.start

        fun finish() = check(active) { "Incomplete subtree" }

        fun close() {
            active = false
        }

        override fun node(
            kind: String,
            span: Span,
            payload: Payload,
            children: (DocumentBuilder.() -> Unit)?,
        ) {
            check(active) { "Document builder is closed or building a child" }
            active = false
            if (depth > documentLimits.depth) limit(path, "depth")
            if (size >= documentLimits.nodes) limit(path, "nodes")
            val at = "$path[${nodes.size}]"
            val canonical = schema.canonicalKind(kind)
            val definition = schema.requireDefinition(canonical, at)
            if (span.start < previous || span.end > bounds.end || span !in source) {
                throw ValidationError("$at.span", "Invalid, overlapping or out-of-bounds UTF-8 span", span = span)
            }
            previous = span.end
            val stored = budget.snapshot(definition.payload, payload, "$at.data")
            val id = size++
            val nested =
                if (children == null) {
                    emptyList()
                } else {
                    siblings(id, span, depth + 1, "$at.children", children)
                }
            if (!definition.accepts(stored, nested)) {
                throw ValidationError("$at.children", "Invalid children of $kind", span = span)
            }
            nodes.add(Node(canonical, span, definition, stored, nested, id, size, parent, nodes.size, depth))
            active = true
        }
    }
}

private fun NodeDefinition.accepts(
    payload: Payload,
    nodes: List<Node>,
): Boolean =
    when (val rule = children) {
        Children.Any -> {
            true
        }

        Children.Leaf -> {
            nodes.isEmpty()
        }

        is Children.Roles -> {
            (!rule.nonempty || nodes.isNotEmpty()) && nodes.all { it.definition.role in rule.roles }
        }

        is Children.Types -> {
            (!rule.nonempty || nodes.isNotEmpty()) && nodes.all { it.kind in rule.types }
        }

        is Children.Sequence -> {
            val width = arity?.invoke(detachedPayload(payload))
            nodes.size >= rule.prefix.size && width != 0 &&
                nodes.indices.all { index ->
                    val node = nodes[index]
                    node.kind == rule.prefix.getOrElse(index) { rule.rest } && (width == null || node.children.size == width)
                }
        }
    }
