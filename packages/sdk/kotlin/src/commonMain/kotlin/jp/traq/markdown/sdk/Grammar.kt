package jp.traq.markdown.sdk

import jp.traq.markdown.core.utf8ByteLength

typealias Plugin = jp.traq.markdown.core.grammar.Plugin

/** An immutable plugin selection under a named rule order. */
class Grammar private constructor(
    val order: String,
    selected: Collection<Plugin>,
) {
    init {
        require(order.isNotEmpty()) { "Expected a rule order" }
        order.utf8ByteLength("$.order")
    }

    val plugins: List<Plugin> =
        buildList {
            addAll(selected)
            sortBy { it.name }
        }

    fun withOrder(order: String): Grammar = if (order == this.order) this else Grammar(order, plugins)

    /** An explicit variant replaces the current one. A bare plugin preserves it. */
    fun with(plugin: Plugin): Grammar {
        val previous = plugins.firstOrNull { it.name == plugin.name }
        if (previous != null && (plugin.variant == null || previous == plugin)) return this

        return Grammar(order, plugins.filterNot { it.name == plugin.name } + plugin)
    }

    /** Removing a plugin also discards its selected variant. */
    fun without(plugin: Plugin): Grammar {
        val remaining = plugins.filterNot { it.name == plugin.name }
        return if (remaining.size == plugins.size) this else Grammar(order, remaining)
    }

    override fun equals(other: Any?): Boolean = other is Grammar && order == other.order && plugins == other.plugins

    override fun hashCode(): Int = 31 * order.hashCode() + plugins.hashCode()

    override fun toString(): String = "Grammar(order=$order, plugins=$plugins)"

    companion object {
        /** Merge repeated selections independently of argument order. */
        fun of(
            order: String,
            vararg plugins: Plugin,
        ): Grammar {
            val selected = mutableMapOf<String, Plugin>()

            for (plugin in plugins) {
                val previous = selected[plugin.name]
                require(previous?.variant == null || plugin.variant == null || previous == plugin) {
                    "Conflicting variants for ${plugin.name}"
                }

                if (previous == null || plugin.variant != null) selected[plugin.name] = plugin
            }

            return Grammar(order, selected.values)
        }
    }
}
