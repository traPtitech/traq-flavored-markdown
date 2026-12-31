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

internal class Snapshot(
    private val schema: DocumentSchema,
    private val source: SourceText,
    private val limits: DocumentLimits = documentLimits,
) {
    private val budget = PayloadBudget(limits.payloadBytes)
    private val indices = LongArray(limits.depth + 1)
    private var size = 0

    private inline fun atNode(
        depth: Int,
        index: Int,
        span: Span,
        action: () -> Unit,
    ) {
        indices[depth - 1] = index.toLong()

        try {
            action()
        } catch (error: ValidationError) {
            if (error.nodePath != null) throw error
            throw error.atNode(SnapshotList(depth) { indices[it] }, span)
        }
    }

    fun build(roots: DocumentBuilder.() -> Unit): Document {
        val maxBytes = limits.sourceBytes

        if (source.byteLength > maxBytes) {
            limit("$.source", "source_bytes", maxBytes, source.byteLength.toLong())
        }

        return Document(source, siblings(-1, null, Span(0, source.byteLength), 1, "$.children", roots), schema)
    }

    // The source tree already satisfies the span, depth and node limits.
    // Check only schema-dependent rules, preserving its nodes and syntax identities.
    fun validate(roots: List<Node>) {
        fun visit(
            node: Node,
            parentKind: String?,
        ) {
            atNode(node.depth, node.index, node.span) {
                val at = "$.records[${node.id}]"
                val definition = requirePlacement(node.kind, parentKind, at, node.span)
                val revalidated =
                    if (definition.payload === node.definition.payload) {
                        budget.reuse(node.payloadBytes, "$at.data")
                        null
                    } else {
                        budget.snapshot(definition.payload, node.payload, "$at.data")
                    }

                for (child in node.children) visit(child, node.kind)

                definition.requireChildren(
                    node.children,
                    node.kind,
                    at,
                    node.span,
                    roleOf = { schema.requireDefinition(it.kind, at, it.span).role },
                    payload = { revalidated ?: node.payload },
                )
            }
        }

        for (root in roots) visit(root, null)
    }

    private fun requirePlacement(
        canonical: String,
        parentKind: String?,
        at: String,
        span: Span,
    ): NodeDefinition {
        val definition = schema.requireDefinition(canonical, at, span)
        val parents = definition.parents

        if (parents != null && (parentKind == null || parentKind !in parents)) {
            val message = if (parentKind == null) "$canonical requires a parent" else "Invalid parent $parentKind for $canonical"
            throw ValidationError("$at.kind", message, span = span)
        }

        return definition
    }

    private fun siblings(
        parent: Int,
        parentKind: String?,
        bounds: Span,
        depth: Int,
        path: String,
        append: DocumentBuilder.() -> Unit,
    ): List<Node> {
        val nodes =
            buildList {
                val siblings = Siblings(parent, parentKind, bounds, depth, path, this)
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
        private val parentKind: String?,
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

            atNode(depth, nodes.size, span) {
                appendNode(kind, span, payload, children)
            }

            active = true
        }

        private fun appendNode(
            kind: String,
            span: Span,
            payload: Payload,
            children: (DocumentBuilder.() -> Unit)?,
        ) {
            val at = "$path[${nodes.size}]"
            if (depth > limits.depth) limit(at, "depth", limits.depth, depth.toLong())
            if (size >= limits.nodes) limit(at, "nodes", limits.nodes, size.toLong() + 1)

            val canonical = schema.canonicalKind(kind)
            val definition = requirePlacement(canonical, parentKind, at, span)

            if (span.start < previous || span.end > bounds.end || span !in source) {
                throw ValidationError("$at.span", "Invalid, overlapping or out-of-bounds UTF-8 span", span = span)
            }
            previous = span.end

            val before = budget.remaining
            val stored = budget.snapshot(definition.payload, payload, "$at.data")
            val payloadBytes = before - budget.remaining

            val id = size++
            val nested =
                if (children == null) {
                    emptyList()
                } else {
                    siblings(id, canonical, span, depth + 1, "$at.children", children)
                }

            definition.requireChildren(nested, kind, at, span) { definition.detachedPayload(stored) }
            nodes.add(Node(canonical, span, definition, stored, payloadBytes, nested, id, size, parent, nodes.size, depth))
        }
    }
}

private inline fun NodeDefinition.requireChildren(
    nodes: List<Node>,
    kind: String,
    at: String,
    span: Span,
    roleOf: (Node) -> String = { it.definition.role },
    payload: () -> Payload,
) {
    val accepted =
        when (val rule = children) {
            Children.Any -> {
                true
            }

            Children.Leaf -> {
                nodes.isEmpty()
            }

            is Children.Roles -> {
                (!rule.nonempty || nodes.isNotEmpty()) && nodes.all { roleOf(it) in rule.roles }
            }

            is Children.Types -> {
                (!rule.nonempty || nodes.isNotEmpty()) && nodes.all { it.kind in rule.types }
            }

            is Children.Sequence -> {
                val width = arity?.invoke(payload())
                nodes.size >= rule.prefix.size && (width == null || width > 0) &&
                    nodes.indices.all { index ->
                        val node = nodes[index]
                        node.kind == rule.prefix.getOrElse(index) { rule.rest } && (width == null || node.children.size == width)
                    }
            }
        }

    if (!accepted) throw ValidationError("$at.children", "Invalid children of $kind", span = span)
}
