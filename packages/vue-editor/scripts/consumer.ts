import {
  type InputPart,
  MarkdownEditor,
  createEditorConfig,
  partsToProjectedText
} from '@traq-flavored-markdown/vue-editor'
import {
  analyzeEditorProbe,
  editInput,
  editorTextBetween,
  getEditor
} from '@traq-flavored-markdown/vue-editor/prosemirror'

type Task = { number: number; title: string }
const task: Task = { number: 17, title: 'Review the API' }

const config = createEditorConfig<Task>({
  references: {
    label: task => task.title,
    parse: text => [{ type: 'text', text }],

    serialize: parts =>
      parts
        .map(part =>
          part.type === 'text' ? part.text : `[[task:${part.reference.number}]]`
        )
        .join('')
  }
})

// Check the published generic SFC declaration with a payload having no traQ fields.
const props: Parameters<typeof MarkdownEditor<Task>>[0] = { config }

const parts: InputPart<Task>[] = [
  { type: 'text', text: '😀 ' },
  { type: 'reference', reference: task }
]
if (
  !props.config ||
  !MarkdownEditor ||
  partsToProjectedText(parts) !== '😀 \uFFFC'
) {
  throw new Error('Packed Vue editor contract failed')
}

if (config.references?.serialize(parts) !== '😀 [[task:17]]') {
  throw new Error('Packed Vue editor serialization failed')
}

for (const helper of [
  analyzeEditorProbe,
  editInput,
  editorTextBetween,
  getEditor
]) {
  if (typeof helper !== 'function') {
    throw new Error('Packed Vue editor integration entry failed')
  }
}
