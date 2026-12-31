package jp.traq.markdown.core.schema

import jp.traq.markdown.core.*

/** A typed payload and structural policies registered under one node kind. */
class NodeDefinition
    @PublishedApi
    internal constructor(
        internal val role: String,
        children: Children,
        internal val payload: RecordShape<out Payload>,
        parents: List<String>?,
        internal val arity: ((Payload) -> Int)?,
    ) {
        internal val parents = parents?.snapshotNames(nonempty = true)
        internal val children =
            when (children) {
                Children.Any, Children.Leaf -> children
                is Children.Roles -> children.copy(roles = children.roles.snapshotNames(children.nonempty))
                is Children.Types -> children.copy(types = children.types.snapshotNames(children.nonempty))
                is Children.Sequence -> children.copy(prefix = children.prefix.snapshotNames(nonempty = false))
            }

        init {
            require(role.isNotEmpty()) { "Empty node role" }
            require(arity == null || children is Children.Sequence) { "Arity requires a child sequence" }
            require(children !is Children.Sequence || children.rest.isNotEmpty()) { "Empty child sequence kind" }
        }

        internal fun detachedPayload(stored: Payload): Payload = if (payload.needsCopy) payload.copyChecked(stored) else stored
    }

private fun List<String>.snapshotNames(nonempty: Boolean): List<String> {
    val names = toList()
    require(!nonempty || names.isNotEmpty()) { "Missing allowed node kinds or roles" }
    require(names.none { it.isEmpty() }) { "Empty node kind or role" }
    return names
}

/**
 * Register the payload shape and structural rules for a node kind.
 * A non-null [parents] list requires an immediate parent with one of those canonical kinds.
 */
inline fun <reified T : Payload> nodeDefinition(
    role: String,
    children: Children,
    payload: RecordShape<T>,
    parents: List<String>? = null,
    noinline arity: ((T) -> Int)? = null,
): NodeDefinition =
    NodeDefinition(
        role,
        children,
        payload,
        parents,
        arity?.let { count -> { count(it as T) } },
    )

sealed interface Children {
    data object Any : Children

    data object Leaf : Children

    data class Roles(
        val roles: List<String>,
        val nonempty: Boolean,
    ) : Children

    data class Types(
        val types: List<String>,
        val nonempty: Boolean,
    ) : Children

    data class Sequence(
        val prefix: List<String>,
        val rest: String,
    ) : Children
}
