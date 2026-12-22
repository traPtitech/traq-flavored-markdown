import {
  EditorContent,
  MarkdownEditor,
  SuggestionMenu,
  createEditor,
  createEditorConfig,
  useMarkdownEditor
} from '@traq-flavored-markdown/editor-vue'
import { ast, createRuntime, v1 } from '@traq-flavored-markdown/traq'
import { dom } from '@traq-flavored-markdown/traq/adapters'
import { createMarkdownServices } from '@traq-flavored-markdown/traq/editor'
import { createMessageView } from '@traq-flavored-markdown/traq/renderer'

const runtime = await createRuntime()
const parser = runtime.compile(v1).withOutput(ast.withSyntax())
const view = createMessageView({
  origin: 'https://example.test',
  serialize: dom()
})

type Task = { number: number; title: string }

const config = createEditorConfig<Task>({
  markdown: createMarkdownServices({ parser, renderer: view.renderer }),
  references: {
    codec: {
      scan: () => [],
      encode: task => `[[task:${task.number}]]`
    },
    label: task => task.title
  }
})

const editor = createEditor({ config, source: 'Review **changes**' })

try {
  type Props = Parameters<typeof MarkdownEditor<Task>>[0]
  const owned: Props = { modelValue: 'text', config }
  const external: Props = { editor }
  // @ts-expect-error An external editor already owns its document.
  const conflicting: Props = { editor, modelValue: 'another document' }
  void conflicting

  if (
    !owned.config ||
    external.editor?.snapshot.document.source !== 'Review **changes**' ||
    !MarkdownEditor ||
    !EditorContent ||
    !SuggestionMenu ||
    typeof useMarkdownEditor !== 'function'
  ) {
    throw new Error('Packed Vue editor contract failed')
  }
} finally {
  editor.dispose()
  runtime.dispose()
}
