import { redo, undo } from '@tiptap/pm/history'
import { selection } from '@traq-flavored-markdown/editor'
import { expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { markdownServices } from '../../../../engine/typescript/tests/helpers/markdown.js'
import { referenceCodec } from '../../../../engine/typescript/tests/helpers/references.js'
import {
  embedded,
  getEditor,
  installMarkdownEditorFixture,
  lastValue,
  makeInput
} from './fixture.js'

installMarkdownEditorFixture()

it('defers requested analysis during composition and shares the settled result', async () => {
  const plain = await makeInput()
  expect(plain.vm.editor.analysis.status).toBe('unavailable')

  const analyze = vi.fn(markdownServices.analyze)
  const wrapper = await makeInput({
    source: '**text**',
    config: { markdown: { ...markdownServices, analyze } }
  })
  const { editor } = wrapper.vm
  editor.element?.dispatchEvent(
    new CompositionEvent('compositionstart', { bubbles: true })
  )
  expect(editor.analysis.status).toBe('pending')
  expect(analyze).not.toHaveBeenCalled()

  editor.element?.dispatchEvent(
    new CompositionEvent('compositionend', { bubbles: true })
  )
  await vi.waitFor(() => expect(editor.analysis.status).toBe('ready'))
  const result = editor.analysis
  if (result.status !== 'ready') throw new Error('Missing analysis')
  expect(result.value.source).toBe('**text**')
  expect(analyze).toHaveBeenCalledOnce()
})

it('retries a source-mode failure once and rejects stale document retries', async () => {
  const error = new Error('analysis failed')
  const analyze = vi.fn(markdownServices.analyze)
  analyze.mockImplementationOnce(() => {
    throw error
  })
  const wrapper = await makeInput({
    source: 'first',
    config: { markdown: { ...markdownServices, analyze } }
  })
  const { editor } = wrapper.vm
  const failure = editor.analysis
  if (failure.status !== 'failed') throw new Error('Expected a failure')

  expect(failure.error).toBe(error)
  expect(editor.analysis.status).toBe('failed')
  editor.setSelection(selection.cursor(2))
  expect(failure.retry()).toBe(true)
  expect(editor.analysis.status).toBe('ready')
  expect(failure.retry()).toBe(false)
  expect(analyze).toHaveBeenCalledTimes(2)

  analyze.mockImplementationOnce(() => {
    throw error
  })
  await wrapper.setProps({ modelValue: 'another' })
  const stale = editor.analysis
  if (stale.status !== 'failed') throw new Error('Expected a failure')
  await wrapper.setProps({ modelValue: 'latest' })
  expect(stale.retry()).toBe(false)
  expect(editor.snapshot.document.source).toBe('latest')
  const event = { operation: 'analysis', documentKey: undefined, cause: error }
  expect(wrapper.emitted('error')).toEqual([[event], [event]])
})

it('preserves input at the parser limit and restores preview after undo', async () => {
  const source = '**b**'.padEnd(65536, 'a')
  const normalize = vi.fn(() => [])
  const wrapper = await makeInput({
    source,
    config: {
      markdown: markdownServices,
      references: {
        codec: referenceCodec,
        label: item => item.label,
        normalize
      }
    }
  })
  await wrapper.setProps({ mode: 'inline' })
  const editor = getEditor(wrapper)
  const end = source.length
  wrapper.vm.editor.setSelection(selection.cursor(end))
  wrapper.vm.editor.insert('!')
  await nextTick()

  expect(lastValue(wrapper)).toBe(source + '!')
  expect(wrapper.vm.editor.snapshot.selection).toEqual(
    selection.cursor(end + 1)
  )
  expect(wrapper.find('.markdown-input-strong').exists()).toBe(false)
  expect(wrapper.emitted('error')).toHaveLength(1)
  expect(normalize).not.toHaveBeenCalled()

  undo(editor.state, editor.view.dispatch)
  expect(wrapper.vm.editor.snapshot.document.source).toBe(source)
  expect(wrapper.find('.markdown-input-strong').exists()).toBe(true)
  redo(editor.state, editor.view.dispatch)
  expect(wrapper.vm.editor.snapshot.document.source).toBe(source + '!')
})

it('keeps composed text when analysis fails on composition end and resumes after deletion', async () => {
  const analyze = vi.fn((source: string) => {
    if (source.includes('語')) throw new Error('too large')
    return markdownServices.analyze(source)
  })
  const wrapper = await makeInput({
    source: '**bold**',
    config: { markdown: { ...markdownServices, analyze } }
  })
  await wrapper.setProps({ mode: 'inline' })
  const editor = getEditor(wrapper)
  wrapper.vm.editor.setSelection(selection.cursor(8))
  editor.view.dom.dispatchEvent(
    new CompositionEvent('compositionstart', { bubbles: true })
  )
  editor.view.dispatch(editor.state.tr.insertText('語'))
  expect(analyze).toHaveBeenCalledOnce()

  editor.view.dom.dispatchEvent(
    new CompositionEvent('compositionend', { bubbles: true })
  )
  await vi.waitFor(() => expect(wrapper.emitted('error')).toHaveLength(1))
  expect(wrapper.vm.editor.snapshot.document.source).toBe('**bold**語')
  expect(wrapper.vm.editor.snapshot.selection).toEqual(selection.cursor(9))
  expect(wrapper.find('.markdown-input-strong').exists()).toBe(false)

  editor.view.dispatch(editor.state.tr.delete(9, 10))
  expect(wrapper.find('.markdown-input-strong').exists()).toBe(true)
  expect(wrapper.vm.editor.snapshot.selection).toEqual(selection.cursor(8))
})

it('normalizes initial references in source mode without involving codec parsing or undo', async () => {
  const wrapper = await makeInput({
    source: '`' + embedded + '`',
    config: {
      markdown: markdownServices,
      references: {
        codec: referenceCodec,
        label: item => item.label,
        normalize: (_parts, analysis) =>
          analysis ? [{ index: 1, text: '@alice' }] : []
      }
    }
  })
  const editor = getEditor(wrapper)
  expect(wrapper.vm.editor.snapshot.document.source).toBe('`@alice`')
  expect(undo(editor.state, editor.view.dispatch)).toBe(false)
})

it('defers normalization and uses a plain newline while analysis fails', async () => {
  const failure = new Error('temporary failure')
  let failed = true
  const analyze = vi.fn((source: string) => {
    if (failed) throw failure
    return markdownServices.analyze(source)
  })

  const normalize = vi.fn(() => [])
  const wrapper = await makeInput({
    source: '- ' + embedded,
    config: {
      markdown: { ...markdownServices, analyze },
      references: {
        codec: referenceCodec,
        label: item => item.label,
        normalize
      }
    }
  })
  await wrapper.setProps({ mode: 'inline' })
  wrapper.vm.editor.setSelection(selection.cursor(3))
  wrapper.vm.editor.insertLineBreak()
  await nextTick()

  expect(wrapper.vm.editor.snapshot.document.source).toBe(
    '- ' + embedded + '\n'
  )
  expect(normalize).not.toHaveBeenCalled()
  expect(analyze).toHaveBeenCalledTimes(2)
  const event = {
    operation: 'analysis',
    documentKey: undefined,
    cause: failure
  }
  expect(wrapper.emitted('error')).toEqual([[event], [event]])

  failed = false
  wrapper.vm.editor.refreshMarkdown()
  expect(analyze).toHaveBeenCalledTimes(3)
  expect(normalize).toHaveBeenCalledOnce()
  expect(wrapper.vm.editor.snapshot.selection).toEqual(selection.cursor(4))
})

const preview = (text: string) => ({
  key: text,
  mount(host: HTMLElement) {
    host.textContent = text
    return { dispose: vi.fn() }
  }
})

it('reveals only the source of a failed mount and retries on refresh', async () => {
  const failure = new Error('failed to mount')
  const render = vi.fn(() => preview('visible'))
  render.mockReturnValueOnce({
    key: 'failed',
    mount(host) {
      host.textContent = 'partial'
      throw failure
    }
  })
  const source = ':one: :two:'
  const wrapper = await makeInput({
    source,
    config: { markdown: { ...markdownServices, render } }
  })
  await wrapper.setProps({ mode: 'inline' })
  await nextTick()
  expect(wrapper.emitted('error')).toEqual([
    [{ operation: 'preview', documentKey: undefined, cause: failure }]
  ])
  expect(wrapper.vm.editor.snapshot.document.source).toBe(source)
  expect(wrapper.findAll('.markdown-input-rendered')).toHaveLength(1)
  expect(wrapper.get('.markdown-input-hidden').text()).toBe(':two:')
  expect(wrapper.text()).not.toContain('partial')

  wrapper.vm.editor.setSelection(selection.cursor(source.length))
  expect(render).toHaveBeenCalledTimes(2)
  wrapper.vm.editor.refreshMarkdown()
  expect(wrapper.findAll('.markdown-input-rendered')).toHaveLength(2)
  expect(wrapper.emitted('error')).toHaveLength(1)
})

it('keeps a failed preview as editable source and updates only changed widget results', async () => {
  let stamp = 'a'
  const render = vi.fn(() => preview(stamp))
  const wrapper = await makeInput({
    source: ':test: tail',
    config: { markdown: { ...markdownServices, render } }
  })
  await wrapper.setProps({ mode: 'inline' })
  const widget = () => wrapper.get('.markdown-input-rendered')
  const initial = widget().element
  wrapper.vm.editor.setSelection(selection.cursor(11))
  wrapper.vm.editor.insert('!')
  expect(widget().element).toBe(initial)

  stamp = 'b'
  wrapper.vm.editor.insert('?')
  expect(widget().text()).toBe('b')
  const failure = new Error('invalid widget')
  render.mockImplementationOnce(() => {
    throw failure
  })
  wrapper.vm.editor.refreshMarkdown()
  await nextTick()
  expect(wrapper.find('.markdown-input-hidden').exists()).toBe(false)
  expect(wrapper.emitted('error')).toEqual([
    [{ operation: 'preview', documentKey: undefined, cause: failure }]
  ])
  expect(wrapper.vm.editor.snapshot.document.source).toBe(':test: tail!?')

  wrapper.vm.editor.setSelection(selection.cursor(12))
  expect(wrapper.find('.markdown-input-rendered').exists()).toBe(false)
  expect(wrapper.emitted('error')).toHaveLength(1)

  stamp = 'c'
  wrapper.vm.editor.refreshMarkdown()
  expect(widget().text()).toBe('c')
})
