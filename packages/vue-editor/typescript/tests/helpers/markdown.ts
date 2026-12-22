import { dom } from '@traq-flavored-markdown/traq/adapters'
import { createMarkdownServices } from '@traq-flavored-markdown/traq/editor'
import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq/node'
import { createHtmlRenderer } from '@traq-flavored-markdown/traq/renderer'
import { afterAll, vi } from 'vitest'

import { markdownFormats as formats } from '../../src/internal/markdown/formats.js'
import type { MarkdownServices } from '../../src/types.js'

const runtime = await createRuntime()

afterAll(() => runtime.dispose())

export const markdownParser = runtime.compile(v1).withOutput(ast.withSyntax())

const renderer = createHtmlRenderer({ serialize: dom() })
const services = createMarkdownServices({ parser: markdownParser, renderer })

export const analyzeMarkdownSource = services.analyze
export const renderPreview = vi.fn<MarkdownServices['render']>(services.render)

export const markdownServices: MarkdownServices = {
  analyze: analyzeMarkdownSource,
  render: renderPreview
}

export const markdownFormats = (source: string) =>
  formats(analyzeMarkdownSource(source))

export const renderMarkdown = (source: string) =>
  renderer.render(markdownParser.parse(source))

export const renderInline = (source: string) =>
  renderer.render(markdownParser.parseInline(source))
