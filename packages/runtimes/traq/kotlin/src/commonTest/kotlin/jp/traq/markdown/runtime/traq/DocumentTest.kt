@file:OptIn(DocumentConstructionApi::class)

package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.*
import jp.traq.markdown.core.schema.*
import jp.traq.markdown.core.spi.DocumentConstructionApi
import jp.traq.markdown.core.spi.buildDocument
import jp.traq.markdown.plugins.commonmark.Text
import jp.traq.markdown.plugins.traq.Stamp
import jp.traq.markdown.plugins.traq.StampAnimation
import jp.traq.markdown.plugins.traq.StampEffects
import jp.traq.markdown.plugins.traq.StampKind
import jp.traq.markdown.plugins.traq.StampSize
import jp.traq.markdown.profile.traq.schema
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.internal.*
import jp.traq.markdown.sdk.*
import kotlin.test.*

class DocumentTest {
    @Test
    fun consumesReparsedSourceAfterTheParserCloses() {
        val original = withRuntime { runtime -> runtime.compile(v1).withOutput(ast).parse("one") }
        val source = original.sourceText.replace(listOf(SourceEdit(original.children.single().span, "日本語")))
        val edited = withRuntime { runtime -> runtime.compile(v1).withOutput(ast.withSyntax()).parse(source) }

        withRuntime { runtime ->
            val renderer = plainText()
            assertEquals("one", runtime.prepare(renderer).process(original))
            assertEquals("日本語", runtime.prepare(renderer).process(edited))
            assertEquals("日本語", runtime.prepare(extractMessage()).process(edited).messageMarkdown)
        }
    }

    @Test
    fun typedCodecsPreserveNestedValues() {
        val animations = mutableListOf(StampAnimation.ROTATE, StampAnimation.WIGGLE)
        val stamp = Stamp(StampEffects(animations, StampSize.NONE), StampKind.HslColor(10, 33.5, 50.0), ":x:")
        val document = schema.buildDocument(SourceText(":x:")) { node("traq.stamp", Span(0, 3), stamp) }
        animations.clear()
        val stored = document.children.single().requirePayload<Stamp>()
        assertEquals(2, stored.effects.animations.size)
        assertNotSame(
            stored.effects.animations,
            document
                .children
                .single()
                .requirePayload<Stamp>()
                .effects.animations,
        )
        assertEquals(StampKind.HslColor(10, 33.5, 50.0), stored.kind)
        assertTrue(
            Native.binding.codec
                .encode(document)
                .isNotEmpty(),
        )
    }

    @Test
    fun preservesUtf8SpansSourceAndSyntaxAfterClose() {
        val source = "\uFEFF日😀\r\n\u0000**強調** :stamp:"
        val document =
            withRuntime { runtime ->
                val grammar = runtime.compile(v1)
                val plain = grammar.withOutput(ast)
                val syntax = grammar.withOutput(ast.withSyntax())
                val before = plain.parse(source)
                val result = syntax.parse(source)
                assertContentEquals(Native.binding.codec.encode(before), Native.binding.codec.encode(result))
                syntax.parse("a different message")
                result
            }

        assertEquals(source, document.source)
        val nodes = document.children.single().children
        val strong = nodes.single { it.kind == "commonmark.strong" }
        assertEquals("**強調**", document.slice(strong.span))
        val syntax = assertNotNull(document.syntaxFor(strong))
        assertSame(syntax, document.syntaxFor(strong))

        val other = withRuntime { runtime -> runtime.compile(v1).withOutput(ast).parse(source) }
        val foreign = other.walk().first { it.node.kind == strong.kind }.node
        assertFailsWith<IllegalArgumentException> { document.syntaxFor(foreign) }

        val stamp = nodes.last()
        assertEquals(source.encodeToByteArray().size, stamp.span.end)
        assertEquals(":stamp:", assertIs<Stamp>(stamp.payload).literal)
        val open = syntax.markers.filterIsInstance<SyntaxMarker.Open>().first()
        assertEquals("**", document.slice(open.spans.single()))
    }

    @Test
    fun rejectsForeignAstAndReusesConsumers() =
        withRuntime { runtime ->
            val parser = runtime.compile(v1).withOutput(ast)
            val document = parser.parse("one\n\ntwo")
            val other = parser.parse("three")
            val custom =
                DocumentSchema(mapOf("app.text" to nodeDefinition<Text>("inline", Children.Leaf, record(Text::value, StringShape, ::Text))))
            val foreign = custom.buildDocument(SourceText("a")) { node("app.text", Span(0, 1), Text("a")) }

            val extractor = extractMessage()
            val error = assertFailsWith<MarkdownException> { runtime.prepare(extractor).process(foreign) }.error
            assertEquals(ErrorCode.INVALID_DOCUMENT, error.code)
            assertEquals("$.records[0].kind", error.path)
            assertEquals(document.source, runtime.prepare(extractor).process(document).messageMarkdown)
            assertEquals("three", runtime.prepare(extractor).process(other).messageMarkdown)

            val renderer = plainText()
            assertFailsWith<MarkdownException> { runtime.prepare(renderer).process(foreign) }
            assertEquals("one two", runtime.prepare(renderer).process(document))
            assertEquals("three", runtime.prepare(renderer).process(other))

            val preserved = plainText(whitespace = WhitespacePolicy.PRESERVE)
            assertContains(runtime.prepare(preserved).process(document), '\n')
        }
}
