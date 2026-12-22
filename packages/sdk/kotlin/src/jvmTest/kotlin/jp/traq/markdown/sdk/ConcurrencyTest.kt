package jp.traq.markdown.sdk

import kotlinx.serialization.json.JsonObject
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class ConcurrencyTest {
    @Test
    fun runtimeCloseWaitsForTheActiveBackendButNotTheHostTransform() {
        val entered = CountDownLatch(1)
        val closing = CountDownLatch(1)
        val closed = CountDownLatch(1)
        val pool = Executors.newFixedThreadPool(2)
        val events = Collections.synchronizedList(mutableListOf<String>())
        val runtime = testBinding.openRuntime()
        val parse: TestCall = { _, _ ->
            entered.countDown()
            assertTrue(closing.await(5, TimeUnit.SECONDS))
            events.add("copied")
            replyFrame(results = """["ok"]""")
        }
        val grammar =
            runtime.openGrammar {
                TestBackend(
                    prepareParser = { TestParser(parse) { events.add("parser") } },
                    release = { events.add("grammar") },
                )
            }
        val output =
            testOutput.map {
                assertTrue(closed.await(5, TimeUnit.SECONDS))
                events.add("mapped")
                it
            }
        val parser = grammar.withOutput(output)

        try {
            val call = pool.submit<String> { parser.parse("source") }
            val close =
                pool.submit {
                    assertTrue(entered.await(5, TimeUnit.SECONDS))
                    closing.countDown()
                    runtime.close()
                    closed.countDown()
                }

            assertEquals("ok", call.get(10, TimeUnit.SECONDS))
            close.get(10, TimeUnit.SECONDS)
            parser.close()
            grammar.close()
            runtime.close()
            assertEquals(listOf("copied", "parser", "grammar", "mapped"), events)
        } finally {
            pool.shutdownNow()
            runtime.close()
        }
    }

    @Test
    fun siblingCannotEnterTheBackendWhileAReplyIsBeingRejected() {
        val decoding = CountDownLatch(1)
        val waiting = CountDownLatch(1)
        val pool = Executors.newFixedThreadPool(2)
        val output =
            testBinding.output<Unit>(JsonObject(emptyMap())) { _, _ ->
                decoding.countDown()
                assertTrue(waiting.await(5, TimeUnit.SECONDS))
                throw ProtocolException("malformed result")
            }

        try {
            testBinding.openRuntime().use { runtime ->
                val grammar =
                    runtime.openGrammar {
                        TestBackend(prepareParser = { TestParser({ _, _ -> replyFrame(results = "[1]") }) })
                    }
                val failing = grammar.withOutput(output)
                val sibling = grammar.withOutput(ast)
                val first =
                    pool.submit {
                        assertFailsWith<ProtocolException> { failing.parse("first") }
                    }
                val second =
                    pool.submit {
                        assertTrue(decoding.await(5, TimeUnit.SECONDS))
                        waiting.countDown()
                        assertFailsWith<IllegalStateException> { sibling.parse("second") }
                    }

                first.get(10, TimeUnit.SECONDS)
                second.get(10, TimeUnit.SECONDS)
            }
        } finally {
            pool.shutdownNow()
        }
    }

    @Test
    fun independentGrammarsInTheSameRuntimeCanParseConcurrently() {
        val entered = CountDownLatch(2)
        val pool = Executors.newFixedThreadPool(2)
        val parse: TestCall = { _, _ ->
            entered.countDown()
            assertTrue(entered.await(5, TimeUnit.SECONDS))
            emptyFrame()
        }

        try {
            testBinding.openRuntime().use { runtime ->
                val first = runtime.openGrammar { TestBackend(parse) }.withOutput(ast)
                val second = runtime.openGrammar { TestBackend(parse) }.withOutput(ast)
                val a = pool.submit<String> { first.parse("one").source }
                val b = pool.submit<String> { second.parseInline("two").source }
                assertEquals("one", a.get(10, TimeUnit.SECONDS))
                assertEquals("two", b.get(10, TimeUnit.SECONDS))
            }
        } finally {
            pool.shutdownNow()
        }
    }
}
