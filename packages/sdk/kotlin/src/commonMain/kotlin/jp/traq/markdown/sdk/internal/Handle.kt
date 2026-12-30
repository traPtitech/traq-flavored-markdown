package jp.traq.markdown.sdk.internal

import jp.traq.markdown.sdk.ProtocolException
import kotlinx.atomicfu.locks.SynchronizedObject
import kotlinx.atomicfu.locks.synchronized
import kotlin.concurrent.Volatile

/** A parent owns all outstanding handles. Independent grammars can run concurrently. */
internal class Handle<T : AutoCloseable>(
    backend: T,
    private val limits: TransferLimits,
    private val parent: Handle<*>? = null,
) : AutoCloseable {
    private val lock = SynchronizedObject()
    private var children: MutableSet<Handle<*>>? = null

    @Volatile
    private var active: T? = backend

    fun checkOpen() {
        check(active != null) { "Markdown handle is closed" }
    }

    fun <R> access(block: (T) -> R): R = synchronized(lock) { block(checkNotNull(active) { "Markdown handle is closed" }) }

    fun <R> validated(block: (T) -> R): R {
        // Failures must stay local to one grammar or standalone consumer.
        if (parent == null) return access(block)

        try {
            return access { backend ->
                try {
                    block(backend)
                } catch (error: ProtocolException) {
                    runCatching { releaseActive() }.exceptionOrNull()?.let(error::addSuppressed)
                    throw error
                }
            }
        } finally {
            if (active == null) parent.detach(this)
        }
    }

    fun <B : AutoCloseable> child(open: (T) -> B): Handle<B> =
        validated { owner ->
            val backend = open(owner)

            try {
                // The factory can reenter close() while it owns the lock.
                checkOpen()
                val owned = children ?: mutableSetOf<Handle<*>>().also { children = it }
                Handle(backend, limits, this).also { owned.add(it) }
            } catch (error: Throwable) {
                runCatching { backend.close() }.exceptionOrNull()?.let(error::addSuppressed)
                throw error
            }
        }

    fun <R> decode(
        request: ByteArray,
        operation: (T, ByteArray) -> ByteArray,
        decoder: (ByteArray) -> R,
    ): R {
        limits.checkedInput(request)
        return validated { decoder(limits.checkedOutput(operation(it, request))) }
    }

    private fun detach(child: Handle<*>) {
        synchronized(lock) { children?.remove(child) }
    }

    // Parent shutdown always acquires locks from the owner towards its children.
    private fun release() = synchronized(lock) { releaseActive() }

    private fun releaseActive() {
        val backend = active ?: return
        active = null

        // A backend may close a sibling while the owner is draining its children.
        val pending = children.orEmpty()
        children = null
        var failure: Throwable? = null

        fun releaseOne(close: () -> Unit) {
            try {
                close()
            } catch (error: Throwable) {
                val previous = failure
                if (previous == null) failure = error else previous.addSuppressed(error)
            }
        }

        for (child in pending) {
            releaseOne { child.release() }
        }

        releaseOne { backend.close() }
        failure?.let { throw it }
    }

    override fun close() {
        try {
            release()
        } finally {
            parent?.detach(this)
        }
    }
}
