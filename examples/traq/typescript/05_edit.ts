import { planLineBreak } from '@traq-flavored-markdown/editor-core'
import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import { analyzeForEditing } from '@traq-flavored-markdown/traq/editor'

using runtime = await createRuntime()

const parser = runtime.compile(v1).withOutput(ast.withSyntax())
const source = '> 12. item'
const selection = { from: source.length, to: source.length }
const plan = planLineBreak(source, selection, {
  analyze: text => analyzeForEditing(parser.parse(text))
})

let next = source

for (const { from, to, text } of [...plan.changes].reverse()) {
  next = next.slice(0, from) + text + next.slice(to)
}

console.log(next)
console.log('Cursor:', plan.selection)
