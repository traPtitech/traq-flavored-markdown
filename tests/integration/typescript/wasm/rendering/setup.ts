import { ast } from '@traq-flavored-markdown/traq'
import { file } from 'bun'

import { createRuntime } from '../../../../support/traq-markdown.ts'
import { presets } from '../presets.ts'

export const wasmBytes = await file(
  new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
).bytes()

const runtime = await createRuntime(wasmBytes)
const commonmark = runtime.compile(presets.commonmark)
export const grammar = runtime.compile(presets.traq.v1)
export const parser = grammar.withOutput(ast)
export const commonParser = () => commonmark.withOutput(ast)
