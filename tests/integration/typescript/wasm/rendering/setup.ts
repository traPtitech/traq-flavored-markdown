import { ast } from '@traq-flavored-markdown/traq'
import { file } from 'bun'

import { createRuntime, presets } from '../../../../support/traq-markdown.ts'

export const wasmBytes = await file(
  new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
).bytes()

const runtime = await createRuntime(wasmBytes)
const commonmark = runtime.compile(presets.commonmark)
export const parser = runtime.compile(presets.traq.v1).withOutput(ast)
export const commonParser = () => commonmark.withOutput(ast)
