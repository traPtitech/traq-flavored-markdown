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
import {
  createMarkdownServices,
  createTraqReferences,
  preview
} from '@traq-flavored-markdown/editor-traq'
import { definitions } from '@traq-flavored-markdown/traq/nodes'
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

const editor = createEditor({
  config,
  document: { source: 'Review **changes**' }
})

try {
  const source = '**review** !{ "type":"user", "id":"a", "raw":"@A" }'
  const markdown = createMarkdownServices({
    parser,
    renderer: view.renderer,
    configure(handlers) {
      handlers.replace(definitions.Strong, () => preview.mark('important'))
    }
  })

  const references = createTraqReferences({ parser })
  const draft = createEditor({
    document: { source },
    config: createEditorConfig({ markdown, references })
  })

  try {
    const { document } = draft.snapshot
    const analysis = markdown.analyze(document.text)

    if (
      document.source !== source ||
      document.text !== '**review** \uFFFC' ||
      !analysis.nodes.some(
        node => node.kind === 'style' && node.style === 'important'
      )
    ) {
      throw new Error('Packed traQ editor integration failed')
    }
  } finally {
    draft.dispose()
  }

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
