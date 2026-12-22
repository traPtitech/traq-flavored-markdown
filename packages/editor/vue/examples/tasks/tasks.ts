import type { ReferenceCodec } from '@traq-flavored-markdown/editor-vue'

// No traQ entity type, UUID, Pinia store or route is needed.
export type Task = { number: number; title: string }

export const tasks = [
  { number: 17, title: 'Write the release notes' },
  { number: 28, title: 'Review the new API' },
  { number: 42, title: 'Fix the keyboard shortcut' }
] as const satisfies readonly Task[]

export const taskCodec: ReferenceCodec<Task> = {
  *scan(source) {
    for (const match of source.matchAll(/\[\[task:(\d+)\]\]/g)) {
      const task = tasks.find(task => task.number === Number(match[1]))
      if (!task) continue

      yield {
        from: match.index,
        to: match.index + match[0].length,
        reference: task
      }
    }
  },

  encode: task => `[[task:${task.number}]]`
}
