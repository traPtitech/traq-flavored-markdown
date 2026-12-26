package jp.traq.markdown.runtime.traq

import jp.traq.markdown.plugins.commonmark.Strong
import jp.traq.markdown.plugins.commonmark.Syntax.CORE
import jp.traq.markdown.plugins.commonmark.Syntax.EMPHASIS
import jp.traq.markdown.plugins.commonmark.Text
import jp.traq.markdown.plugins.extensions.InlineMath
import jp.traq.markdown.plugins.extensions.Syntax.MATH
import jp.traq.markdown.plugins.traq.Spoiler
import jp.traq.markdown.plugins.traq.Stamp
import jp.traq.markdown.plugins.traq.Syntax
import jp.traq.markdown.profile.traq.grammarOf
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.sdk.*
import kotlin.test.*

class GrammarTest {
    private fun TraqRuntime.inlinePayload(
        recipe: Grammar,
        source: String,
    ) = compile(recipe).use { grammar ->
        val document = grammar.withOutput(ast).parseInline(source)
        document.children.single().payload
    }

    @Test
    fun removingAndRestoringMathPreservesTheOriginalGrammar() {
        withRuntime { runtime ->
            val source = "\$x\$"
            val withoutMath = v1.without(MATH)
            assertIs<Text>(runtime.inlinePayload(withoutMath, source))
            assertIs<InlineMath>(runtime.inlinePayload(withoutMath.with(MATH), source))
            assertIs<InlineMath>(runtime.inlinePayload(v1, source))
        }
    }

    @Test
    fun emphasisCanBeSelectedIndependentlyOfOtherCommonMarkSyntax() {
        withRuntime { runtime ->
            val source = "**hello**"
            val core = grammarOf(CORE)
            assertIs<Text>(runtime.inlinePayload(core, source))
            assertIs<Strong>(runtime.inlinePayload(core.with(EMPHASIS), source))

            val plain = v1.without(EMPHASIS)
            assertIs<Text>(runtime.inlinePayload(plain, source))
            assertIs<Strong>(runtime.inlinePayload(plain.with(EMPHASIS), source))
        }
    }

    @Test
    fun customGrammarsUseTheProfileRuleOrder() {
        withRuntime { runtime ->
            val source = ":wave:"
            val core = runtime.compile(grammarOf(CORE)).withOutput(ast)
            assertIs<Text>(
                core
                    .parseInline(source)
                    .children
                    .single()
                    .payload,
            )

            val custom = runtime.compile(grammarOf(Syntax.STAMP, MATH, CORE)).withOutput(ast)
            assertIs<Stamp>(
                custom
                    .parseInline(source)
                    .children
                    .single()
                    .payload,
            )
            assertIs<InlineMath>(
                custom
                    .parseInline("\$x\$")
                    .children
                    .single()
                    .payload,
            )
        }
    }

    @Test
    fun v1UsesBangForSpoilers() {
        withRuntime { runtime ->
            val parser = runtime.compile(v1).withOutput(ast)
            assertIs<Spoiler>(
                parser
                    .parseInline("!!secret!!")
                    .children
                    .single()
                    .payload,
            )
            assertIs<Text>(
                parser
                    .parseInline("||secret||")
                    .children
                    .single()
                    .payload,
            )
        }
    }

    @Test
    fun unsupportedOrdersAndVariantsFailBeforeOpeningTheParser() {
        fun rejects(
            grammar: Grammar,
            path: String,
        ) {
            val failure = assertFailsWith<MarkdownException> { withRuntime { runtime -> runtime.compile(grammar) } }
            assertEquals("compile", failure.operation)
            assertEquals(ErrorCode.INVALID_GRAMMAR, failure.error.code)
            assertEquals(path, failure.error.path)
        }

        rejects(Grammar.of("missing/order", CORE), "$.order")
        rejects(grammarOf(CORE, Syntax.SPOILER.copy(variant = "missing")), "$.plugins[1]")
    }

    @Test
    fun supportsIndependentGrammarsAndInlineSyntax() =
        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val outer = grammar.withOutput(ast)
            val custom =
                runtime.compile(v1.without(Syntax.STAMP)).use { other ->
                    val parser = other.withOutput(ast)
                    assertIs<Text>(
                        parser
                            .parseInline(":stamp:")
                            .children
                            .single()
                            .payload,
                    )
                    assertEquals(
                        "commonmark.paragraph",
                        outer
                            .parse(":stamp:")
                            .children
                            .single()
                            .kind,
                    )
                    parser
                }

            assertFailsWith<IllegalStateException> { custom.parse("") }

            val inline = grammar.withOutput(ast.withSyntax()).parseInline(":stamp:")
            assertIs<Stamp>(inline.children.single().payload)
            assertEquals(1, inline.nodeCount)
            assertTrue(inline.detachedMarkers.isEmpty())
        }

    @Test
    fun catalogPublishesReadOnlyOrdersAndVariants() {
        val catalog = capabilities.catalog
        assertContains(catalog.orders, v1.order)
        val spoiler = catalog.pluginExports.single { "${it.group}/${it.member}" == Syntax.SPOILER.name }
        assertEquals(listOf("bang"), spoiler.variants)

        val lists =
            listOf(
                catalog.rules,
                catalog.plugins,
                catalog.groups,
                catalog.orders,
                catalog.pluginExports,
                catalog.plugins.first().rules,
                spoiler.variants,
            )

        for (list in lists) {
            val before = list.toList()
            assertTrue(before.isNotEmpty())
            if (list is MutableList<*>) assertFails { list.clear() }
            assertEquals(before, list)
        }
    }
}
