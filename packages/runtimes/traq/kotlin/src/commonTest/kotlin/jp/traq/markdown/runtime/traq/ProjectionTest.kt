package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.*
import jp.traq.markdown.core.schema.*
import jp.traq.markdown.plugins.commonmark.Text
import jp.traq.markdown.plugins.traq.ReferenceKind
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.internal.*
import jp.traq.markdown.sdk.*
import jp.traq.markdown.sdk.spi.*
import kotlinx.serialization.json.*
import kotlin.test.*

class ProjectionTest {
    @Test
    fun standaloneOutputsCanBePreparedBeforeOpeningARuntime() {
        val output = combine(plainText(), extractMessage(), ::Pair)

        withRuntime { runtime ->
            val document = runtime.compile(v1).withOutput(ast).parse("**hello**")
            runtime.prepare(output).use { processor ->
                val (text, message) = processor.process(document)
                assertEquals("hello", text)
                assertEquals("**hello**", message.messageMarkdown)
            }
        }
    }

    @Test
    fun standaloneOutputsRejectAnOversizedOrigin() {
        val origin = Origin("x".repeat(MAX_ORIGIN_BYTES.toInt() + 1))

        val outputs = listOf("plainText" to { plainText(origin) }, "extractMessage" to { extractMessage(origin) })

        for ((operation, create) in outputs) {
            val failure = assertFailsWith<MarkdownException> { create() }
            assertEquals(operation, failure.operation)
            assertEquals(ErrorCode.RESOURCE_LIMIT, failure.error.code)
            assertEquals("origin_bytes", failure.error.resource)
        }
    }

    @Test
    fun processorAppliesNativeOutputToExistingDocument() {
        withRuntime { runtime ->
            val document = runtime.compile(v1).withOutput(ast).parse("**hello**")
            val renderer = plainText()
            val processor = runtime.prepare(combine(ast, renderer, ::Pair))

            val (same, text) = processor.process(document)
            assertSame(document, same)
            assertEquals("hello", text)
            assertEquals(text, processor.process(document).second)

            processor.close()
            assertFailsWith<IllegalStateException> { processor.process(document) }
        }
    }

    @Test
    fun syntaxIsCheckedBeforeNativeAndHostWorkAndPreservedAcrossCalls() {
        val output = combine(ast.withSyntax(), plainText(), ::Pair)

        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val source = "**hello**"
            val plain = grammar.withOutput(ast).parseInline(source)
            val syntax = grammar.withOutput(ast.withSyntax()).parseInline(source)
            val processor = runtime.prepare(output)
            grammar.close()

            val failure = assertFailsWith<MarkdownException> { processor.process(plain) }
            assertEquals(ErrorCode.MISSING_SYNTAX, failure.error.code)
            assertEquals("process", failure.operation)

            val (same, text) = processor.process(syntax)
            assertSame(syntax, same)
            assertEquals("hello", text)
        }
    }

    @Test
    fun preparedHandlesRetainSyntaxAndOrderedResultsAcrossModes() {
        val codec = Native.binding.codec
        val source = "**強調**"
        val text = DocumentProjection.PlainText(PlainTextRendererOptions())

        for (jobs in listOf(emptyList(), listOf(text.encode()))) {
            val options = projectionOptions(jobs, DocumentMode.WITH_SYNTAX)
            val parser = nativeGrammar().use { it.prepare(options) }
            options.fill(0)

            parser.use {
                for (mode in ParseMode.entries) {
                    val bytes = parser.parse(source.encodeToByteArray(), mode)
                    val frame = codec.decodeProjection(bytes, source, true, jobs.size, includeSyntax = true)
                    val syntax = assertNotNull(frame.syntax)
                    assertSame(frame.document, syntax)

                    val strong =
                        syntax
                            .walk()
                            .first { it.node.kind == "commonmark.strong" }
                            .node
                    assertNotNull(syntax.syntaxFor(strong))

                    if (jobs.isEmpty()) {
                        assertTrue(frame.results.isEmpty())
                    } else {
                        assertEquals("強調", Json.decodeFromJsonElement<String>(frame.results.single()))
                    }
                }
            }
        }
    }

    @Test
    fun rejectsInvalidOptionsDuringPreparationAndKeepsTheGrammarUsable() {
        nativeGrammar().use { grammar ->
            val invalid = """{"ast":false,"syntax":true,"jobs":[]}""".encodeToByteArray()
            val failure = assertFailsWith<MarkdownException> { grammar.prepare(invalid).close() }
            assertEquals(ErrorCode.INVALID_REQUEST, failure.error.code)

            val options = projectionOptions(emptyList(), DocumentMode.OMIT)
            grammar.prepare(options).use { parser ->
                val bytes = parser.parse(byteArrayOf(), ParseMode.INLINE)
                val reply = Native.binding.codec.decodeProjection(bytes, "", includeDocument = false, resultCount = 0)
                assertTrue(reply.results.isEmpty())
            }
        }
    }

    @Test
    fun combinedValuesRemainUsableAfterClosingTheRuntime() {
        val origin = Origin("https://q.example.test")
        val file = "00000000-0000-0000-0000-000000000001"
        val source = "**Notes**\n\nhttps://q.example.test/files/$file"
        val (document, result) =
            withRuntime { runtime ->
                val renderer = plainText(origin)
                val extractor = extractMessage(origin)
                val output = combine(ast.withSyntax(), combine(renderer, extractor, ::Pair), ::Pair)
                runtime.compile(v1).withOutput(output).parse(source)
            }

        assertEquals("Notes [添付ファイル]", result.first)
        assertEquals(listOf(file), result.second.attachments)
        assertEquals(source, document.source)

        withRuntime { runtime ->
            assertEquals(result.first, runtime.prepare(plainText(origin)).process(document))
            assertEquals(result.second, runtime.prepare(extractMessage(origin)).process(document))
        }
    }

    @Test
    fun combinesDifferentOptionsForTheSameConsumerKind() =
        withRuntime { runtime ->
            val origin = Origin("https://q.example.test")
            val file = "00000000-0000-0000-0000-000000000001"
            val source = "first\n\nhttps://q.example.test/files/$file"
            val collapsed = plainText(origin)
            val preserved = plainText(origin, WhitespacePolicy.PRESERVE)
            val local = extractMessage(origin)
            val remote = extractMessage(Origin("https://other.example.test"))
            val output = combine(combine(collapsed, preserved, ::Pair), combine(local, remote, ::Pair), ::Pair)
            val grammar = runtime.compile(v1)
            val (texts, extractions) = grammar.withOutput(output).parse(source)
            val document = grammar.withOutput(ast).parse(source)

            assertEquals("first [添付ファイル]", texts.first)
            assertContains(texts.second, '\n')
            assertEquals(runtime.prepare(preserved).process(document), texts.second)
            assertEquals(listOf(file), extractions.first.attachments)
            assertTrue(extractions.second.attachments.isEmpty())
            assertEquals(runtime.prepare(local).process(document), extractions.first)
        }

    @Test
    fun evaluatesSharedOutputsOnceAndSharesTheDocumentWithSyntax() =
        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val renderer = plainText()
            var calls = 0
            val text =
                renderer.map {
                    calls++
                    it
                }
            val document = combine(ast, ast.withSyntax(), ::Pair)
            val output = combine(document, combine(text, text, ::Pair), ::Pair)
            val parser = grammar.withOutput(output)
            val (trees, texts) = parser.parseInline("one")

            assertSame(trees.first, trees.second)
            assertIs<Text>(
                trees.first.children
                    .single()
                    .payload,
            )
            assertEquals("one" to "one", texts)
            assertEquals(1, calls)
            assertEquals("two" to "two", parser.parse("**two**").second)
            assertEquals(2, calls)
        }

    @Test
    fun mapsCanReenterTheGrammarAndCloseTheirOwnParser() =
        withRuntime { runtime ->
            val grammar = runtime.compile(v1)
            val nested = grammar.withOutput(ast)
            lateinit var parser: Parser<Pair<String, String>>
            val text =
                plainText().map {
                    parser.close()
                    nested.parseInline(it).source
                }
            parser = grammar.withOutput(combine(text, references.unembeddedSource, ::Pair))

            assertEquals("one" to "**one**", parser.parse("**one**"))
            assertFailsWith<IllegalStateException> { parser.parse("closed") }
            assertEquals("two", nested.parse("two").source)
        }

    @Test
    fun projectionsMatchIndependentConsumersAndPreserveJobOrder() =
        withRuntime { runtime ->
            val id = "00000000-0000-0000-0000-000000000001"
            val file = "00000000-0000-0000-0000-000000000002"
            val origin = "https://q.example.test"
            val source = """**!{"type":"user","id":"$id","raw":"@alice"}** $origin/files/$file"""
            val renderer = plainText(Origin(origin))
            val extractor = extractMessage(Origin(origin))
            val rendered = combine(renderer, extractor, ::Pair)
            val links = combine(references.embeddingPlan, references.unembeddedSource, ::Pair)
            val output = combine(ast, combine(rendered, links, ::Pair), ::Pair)
            val (document, results) = runtime.compile(v1).withOutput(output).parse(source)
            val (text, extraction) = results.first
            val (plan, unembedded) = results.second

            assertEquals("@alice [添付ファイル]", text)
            assertEquals(listOf(id), extraction.references.mentions)
            assertEquals(listOf(file), extraction.attachments)
            assertTrue(plan.candidates.isEmpty())
            assertEquals("**@alice** $origin/files/$file", unembedded)
            assertEquals(extraction, runtime.prepare(extractor).process(document))
            assertEquals(text, runtime.prepare(renderer).process(document))
        }

    @Test
    fun projectsWithoutAstAndPlansAtByteOffsets() =
        withRuntime { runtime ->
            val parser = runtime.compile(v1).withOutput(references.embeddingPlan)
            val candidates = parser.parseInline("😀 @alice").candidates
            val prefixes = listOf("@alice", "@alic", "@ali", "@al", "@a")
            assertEquals(prefixes.size * 2, candidates.size)

            for ((prefix, pair) in prefixes.zip(candidates.chunked(2))) {
                assertEquals(listOf(ReferenceKind.USER, ReferenceKind.GROUP), pair.map { it.kind })

                for (candidate in pair) {
                    assertEquals(Span(5, 5 + prefix.length), candidate.span)
                    assertEquals(prefix, candidate.raw)
                }
            }
        }

    @Test
    fun rejectsInvalidOverlappingCandidatesWhileDecoding() {
        val valid = """{"start":0,"raw":"@é","prefixes":[{"count":1,"end":3,"name":"é","kinds":["user"]}]}"""

        val invalidCandidates =
            listOf(
                valid.replace("@\u00E9", "@x"),
                valid.replace("[\"user\"]", "[\"user\",\"group\",\"user\"]"),
                valid.replace("\"count\":1", "\"count\":0"),
                valid.replace("\"count\":1", "\"count\":2"),
                valid.replace("\"count\":1", "\"count\":4294967297"),
                valid.replace("\"end\":3", "\"end\":2"),
                valid.replace("\"end\":3", "\"end\":4"),
            )

        for (invalid in invalidCandidates) {
            assertFailsWith<ProtocolException> { decodeTargets("$valid,$invalid", "@é") }
        }
    }

    @Test
    fun preservesSourceBytesAndAuthoredUuidSpelling() {
        val source = "\uFEFF@a\r\n\u0000"
        val candidate = """{"start":3,"raw":"@a","prefixes":[{"count":1,"end":5,"name":"a","kinds":["user"]}]}"""
        val plan = decodeTargets(candidate, source)

        val id = "urn:uuid:00000000-0000-0000-0000-000000000001"
        val expected = "\uFEFF" + """!{"type":"user","raw":"@a","id":"$id"}""" + "\r\n\u0000"

        assertEquals(expected, plan.apply { _, _ -> id })
    }

    @Test
    fun embeddingPlansKeepTheirOriginalSourceAndTryEachKindUntilOneResolves() {
        val source = "😀 @alice "
        val plan = withRuntime { it.compile(v1).withOutput(references.embeddingPlan).parseInline(source) }
        val id = "00000000-0000-0000-0000-000000000001"
        val calls = mutableListOf<ReferenceKind>()

        assertEquals(source, plan.apply { _, _ -> null })

        val embedded =
            plan.apply { kind, name ->
                assertEquals("alice", name)
                calls.add(kind)
                id.takeIf { kind == ReferenceKind.GROUP }
            }

        assertEquals(listOf(ReferenceKind.USER, ReferenceKind.GROUP), calls)
        assertEquals("""😀 !{"type":"group","raw":"@alice","id":"$id"} """, embedded)
        assertEquals(source, withRuntime { it.compile(v1).withOutput(references.unembeddedSource).parseInline(embedded) })

        calls.clear()
        plan.apply { kind, _ ->
            calls.add(kind)
            id
        }
        assertEquals(listOf(ReferenceKind.USER), calls)
    }

    @Test
    fun singleOutputsMatchBatchResultsForBothModes() =
        withRuntime { runtime ->
            val source = "**Hi** @alice"
            val origin = Origin("https://q.example.test")
            val grammar = runtime.compile(v1)
            val renderer = plainText(origin, WhitespacePolicy.PRESERVE)
            val extractor = extractMessage(origin)
            val rendered = combine(renderer, extractor, ::Pair)
            val links = combine(references.embeddingPlan, references.unembeddedSource, ::Pair)
            val batch = grammar.withOutput(combine(rendered, links, ::Pair))
            val text = grammar.withOutput(renderer)
            val info = grammar.withOutput(extractor)
            val plan = grammar.withOutput(references.embeddingPlan)
            val unembedded = grammar.withOutput(references.unembeddedSource)

            for (mode in ParseMode.entries) {
                fun <T> Parser<T>.read() = if (mode == ParseMode.DOCUMENT) parse(source) else parseInline(source)

                val (values, references) = batch.read()
                assertEquals(text.read() to info.read(), values)
                assertEquals(plan.read() to unembedded.read(), references)
            }

            assertEquals("", text.parse(""))
        }
}
