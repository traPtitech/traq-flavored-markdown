<template>
  <main>
    <h1>Markdown editor with task references</h1>
    <p>
      Type <kbd>@</kbd> to select a task. Use Enter to confirm and Backspace to
      edit it.
    </p>
    <MarkdownEditor
      v-model="source"
      :config="config"
      placeholder="Write a note and mention @task"
      class="input"
      data-testid="task-input"
    >
      <template
        #suggestions="{ popupId, optionId, items, activeIndex, select }"
      >
        <ul :id="popupId" role="listbox" aria-label="Tasks">
          <li
            v-for="(item, index) in items"
            :id="optionId(index)"
            :key="index"
            role="option"
            tabindex="-1"
            :aria-selected="index === activeIndex"
            @mousedown.prevent
            @click="select(index)"
          >
            {{ item.label }}
          </li>
        </ul>
      </template>
    </MarkdownEditor>
    <h2>Stored source</h2>
    <pre data-testid="stored-source">{{ source }}</pre>
  </main>
</template>

<script setup lang="ts">
import { isLiteralSource } from '@traq-flavored-markdown/traq/editor'
import {
  type InputPart,
  MarkdownEditor,
  type MarkdownServices,
  createEditorConfig,
  partsToProjectedText
} from '@traq-flavored-markdown/vue-editor'
import { ref } from 'vue'

import { type Task, taskCodec, tasks } from './tasks.js'

const props = defineProps<{ markdown: MarkdownServices }>()
const source = ref('Review **these tasks** with [[task:17]].\n\n- ')

function normalize(
  parts: readonly InputPart<Task>[],
  analysis = props.markdown.analyze(partsToProjectedText(parts))
) {
  const literals = analysis.nodes.filter(isLiteralSource)
  let offset = 0

  return parts.flatMap((part, index) => {
    const literal = literals.some(
      node => node.range.from <= offset && offset < node.range.to
    )

    offset += part.type === 'text' ? part.text.length : 1

    return literal && part.type === 'reference'
      ? [{ index, text: taskCodec.serialize([part]) }]
      : []
  })
}

const label = (task: Task) => `#${task.number} ${task.title}`

const config = createEditorConfig<Task>({
  markdown: props.markdown,
  references: {
    ...taskCodec,
    label,
    editText: task => `@${task.number}`,
    parse(source) {
      const parts = [...taskCodec.parse(source)]

      for (const { index, text } of normalize(parts)) {
        parts[index] = { type: 'text', text }
      }

      return parts
    },
    normalize
  },
  suggestions: {
    query({ text, selection }) {
      const cursor = selection.from
      if (selection.to !== cursor) return

      const match = /@([\w ]*)$/.exec(text.slice(0, cursor))
      if (!match) return

      const literal = props.markdown
        .analyze(text)
        .nodes.some(
          node =>
            isLiteralSource(node) &&
            node.range.from <= cursor &&
            cursor < node.range.to
        )
      if (literal) return

      const word = match[0].slice(1).toLowerCase()
      const matches = tasks.filter(task =>
        label(task).toLowerCase().includes(word)
      )

      return {
        range: { from: match.index, to: cursor },
        items: matches.map(task => ({
          label: label(task),
          parts: [
            { type: 'reference', reference: task },
            { type: 'text', text: ' ' }
          ]
        }))
      }
    }
  }
})
</script>

<style>
body {
  margin: 0;
  color: #17212b;
  background: #f4f6f8;
  font:
    16px/1.6 system-ui,
    sans-serif;
}

main {
  max-width: 760px;
  margin: 64px auto;
  padding: 0 24px;
}

.input {
  padding: 20px;
  border: 1px solid #ccd2d8;
  border-radius: 8px;
  background: white;
}

pre {
  padding: 16px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: #e9edf2;
  border-radius: 8px;
}

ul {
  padding: 0;
  list-style: none;
}

li[role='option'] {
  padding: 8px;
  cursor: pointer;
}

li[aria-selected='true'] {
  background: #e6f0ff;
}
</style>
