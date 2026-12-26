import { expect, it, onTestFinished } from 'vitest'

import {
  type CreateEditorOptions,
  type EditorChange,
  type MarkdownServices,
  createClipboard,
  createEditor,
  createEditorConfig,
  createSuggestions,
  selection
} from '../../src/index.js'
import { markdownServices } from '../helpers/markdown.js'

function mount(options: CreateEditorOptions) {
  const editor = createEditor(options)
  const host = document.createElement('div')
  document.body.append(host)

  onTestFinished(() => {
    editor.dispose()
    host.remove()
  })

  editor.mount(host)
  return editor
}

it('takes a snapshot of config getters while keeping keymap and change receivers', () => {
  class Config {
    enabled = true
    key = ''

    get clipboard() {
      return this.enabled ? { paste: () => 'cat' } : {}
    }

    keymap(event: KeyboardEvent) {
      this.key = event.key
      return true
    }
  }

  const config = new Config()

  class Options {
    config = createEditorConfig(config)
    text = ''

    onChange({ current }: EditorChange) {
      this.text = current.document.source
    }
  }

  const options = new Options()
  config.enabled = false

  const editor = mount(options)

  expect(options.config.clipboard?.paste).toBeDefined()
  editor.element!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2' }))
  expect(config.key).toBe('F2')

  editor.insert('cat')
  expect(options.text).toBe('cat')
})

it('forwards object literal methods to their original mutable owner', () => {
  const provider = {
    calls: 0,
    query() {
      this.calls++
      return undefined
    }
  }

  const editor = mount({ config: { suggestions: createSuggestions(provider) } })
  editor.element!.focus()
  expect(provider.calls).toBeGreaterThan(0)
})

it('shares the host analyzer and its cache between previews and public analysis', () => {
  class Markdown implements MarkdownServices {
    analyses = 0
    renders = 0

    analyze(source: string) {
      this.analyses++
      return markdownServices.analyze(source)
    }

    render(...args: Parameters<MarkdownServices['render']>) {
      this.renders++
      return markdownServices.render(...args)
    }
  }

  const markdown = new Markdown()
  const editor = mount({
    document: { source: '![x](https://example.com/image.png)' },
    config: createEditorConfig({ markdown })
  })

  expect(editor.analysis.status).toBe('ready')
  expect(markdown.analyses).toBe(1)
  expect(markdown.renders).toBe(1)

  editor.refreshMarkdown()
  expect(editor.analysis.status).toBe('ready')
  expect(markdown.analyses).toBe(2)
})

it.each(['direct', 'factory'])(
  'keeps the suggestion provider during composition (%s)',
  path => {
    class Suggestions {
      #label = 'cat'
      checks = 0

      duringComposition() {
        this.checks++
        return true
      }

      query() {
        return {
          range: { from: 0, to: 1 },
          items: [{ label: this.#label, parts: [] }]
        }
      }
    }

    const provider = new Suggestions()
    const suggestions =
      path === 'direct' ? provider : createSuggestions(provider)

    const editor = mount({
      document: { source: '@' },
      config: { suggestions }
    })
    const element = editor.element!

    element.focus()
    element.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true })
    )
    editor.suggestions.update()

    expect(provider.checks).toBeGreaterThan(0)
    expect(editor.suggestions.menu?.items[0]?.label).toBe('cat')
  }
)

it('keeps clipboard hooks on the same host instance across copy and paste', () => {
  class Clipboard {
    #text = ''
    attachments = 0

    copy({ text }: { text: string }) {
      this.#text = text
    }

    files() {
      this.attachments++
    }

    paste() {
      return this.#text.toUpperCase()
    }
  }

  const provider = new Clipboard()
  const editor = mount({
    document: { source: 'cat' },
    config: { clipboard: createClipboard(provider) }
  })

  editor.setSelection(selection.range(0, 3))

  for (const type of ['copy', 'paste']) {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [new File([], 'photo.png')],
        setData: () => undefined,
        getData: () => 'plain'
      }
    })

    editor.element!.dispatchEvent(event)
  }

  expect(editor.snapshot.document.source).toBe('CAT')
  expect(provider.attachments).toBe(1)
})
