package jp.traq.markdown.runtime.traq

import jp.traq.markdown.plugins.commonmark.Syntax.CORE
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
    @Test
    fun removingAndRestoringMathPreservesTheOriginalGrammar() {
        val source = "\$x\$"
        val withoutMath = v1.without(MATH)
        assertIs<Text>(withParser(withoutMath) { parseInline(source) }.children.single().payload)
        assertIs<InlineMath>(withParser(withoutMath.with(MATH)) { parseInline(source) }.children.single().payload)
        assertIs<InlineMath>(withParser(v1) { parseInline(source) }.children.single().payload)
    }

    @Test
    fun customGrammarsUseTheProfileRuleOrder() {
        val source = ":wave:"
        val core = withParser(grammarOf(CORE)) { parseInline(source) }
        assertIs<Text>(core.children.single().payload)

        val custom = grammarOf(Syntax.STAMP, MATH, CORE)
        withParser(custom) {
            assertIs<Stamp>(parseInline(source).children.single().payload)
            assertIs<InlineMath>(parseInline("\$x\$").children.single().payload)
        }
    }

    @Test
    fun v1UsesBangForSpoilers() {
        withParser(v1) {
            assertIs<Spoiler>(parseInline("!!secret!!").children.single().payload)
            assertIs<Text>(parseInline("||secret||").children.single().payload)
        }
    }

    @Test
    fun unsupportedOrdersAndVariantsFailBeforeOpeningTheParser() {
        fun rejects(
            grammar: Grammar,
            path: String,
        ) {
            val failure = assertFailsWith<MarkdownException> { withParser(grammar) { fail("Unexpected parser") } }
            assertEquals(ErrorCode.INVALID_REQUEST, failure.error.code)
            assertEquals(path, failure.error.path)
        }

        rejects(Grammar.of("missing/order", CORE), "$.order")
        rejects(grammarOf(CORE, Syntax.SPOILER.copy(variant = "missing")), "$.plugins[1]")
    }

    @Test
    fun supportsIndependentGrammarsAndInlineSyntax() =
        withParser(v1) {
            val outer = this
            val custom =
                withParser(v1.without(Syntax.STAMP)) {
                    assertIs<Text>(parseInline(":stamp:").children.single().payload)
                    assertEquals(
                        "commonmark.paragraph",
                        outer
                            .parse(":stamp:")
                            .children
                            .single()
                            .kind,
                    )
                    this
                }
            assertFailsWith<IllegalStateException> { custom.parse("") }
            val inline = parseInlineWithSyntax(":stamp:")
            assertIs<Stamp>(
                inline.document.children
                    .single()
                    .payload,
            )
            assertEquals(1, inline.document.nodeCount)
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
