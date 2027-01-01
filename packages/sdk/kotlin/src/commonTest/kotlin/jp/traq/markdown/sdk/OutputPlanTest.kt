package jp.traq.markdown.sdk

import kotlinx.serialization.json.JsonObject
import kotlin.test.*

class OutputPlanTest {
    @Test
    fun deepSharedOutputsPrepareAndEvaluateOncePerCall() {
        var calls = 0
        var chain = ast.map { ++calls }

        repeat(10_000) {
            chain = chain.map { it + 1 }
        }

        val output = combine(chain, chain, ::Pair)
        testBinding.openRuntime().use { runtime ->
            val plan = OutputPlan(runtime, output)
            assertEquals(1, plan.size)

            val grammar = runtime.openGrammar { TestBackend({ _, _ -> emptyFrame() }) }
            val parser = grammar.withOutput(output)
            val document = grammar.withOutput(ast).parse("source")
            val processor = runtime.prepare(output) { fail("Unexpected native request") }

            assertEquals(10_001 to 10_001, parser.parse("source"))
            assertEquals(10_002 to 10_002, processor.process(document))
            assertEquals(2, calls)
        }
    }

    @Test
    fun nativeResultsStayLiveUntilTheirHostBranchRuns() {
        val other = testBinding.output(JsonObject(emptyMap())) { value, _ -> value.toString() }
        val left = combine(testOutput, ast) { text, document -> text + document.source }
        val output = combine(left, other, ::Pair)
        val backend =
            TestBackend(
                prepareParser = {
                    TestParser({ _, _ -> replyFrame(document = emptyFrame(), results = """["first",42]""") })
                },
            )

        testBinding.openRuntime().use { runtime ->
            val parser = runtime.openGrammar { backend }.withOutput(output)
            assertEquals("first!" to "42", parser.parse("!"))
        }
    }

    @Test
    fun sharedInputsSurviveBothBranchesInDefinitionOrder() {
        val events = mutableListOf<String>()
        val shared =
            ast.map {
                events.add("shared")
                it.source
            }

        val first =
            shared.map {
                events.add("first")
                it.length
            }

        val second =
            shared.map {
                events.add("second")
                it.uppercase()
            }

        val output = combine(combine(first, second, ::Pair), shared, ::Pair)

        testBinding.openRuntime().use { runtime ->
            val grammar = runtime.openGrammar { TestBackend({ _, _ -> emptyFrame() }) }
            val parser = grammar.withOutput(output)

            assertEquals((3 to "ABC") to "abc", parser.parse("abc"))
            assertEquals(listOf("shared", "first", "second"), events)
        }
    }
}
