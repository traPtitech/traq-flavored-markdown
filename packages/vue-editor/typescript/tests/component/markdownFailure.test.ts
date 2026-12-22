import { redo, undo } from '@tiptap/pm/history'
import { expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { markdownServices } from '../helpers/markdown.js'
import { referenceCodec } from '../helpers/references.js'
import {
  embedded,
  getEditor,
  installMarkdownEditorFixture,
  lastValue,
  makeInput
} from './fixture.js'

installMarkdownEditorFixture()

it('preserves input at the parser limit and restores preview after undo', async () => {
  const source = '**b**'.padEnd(65536, 'a')
  const normalize = vi.fn(() => [])
  const wrapper = await makeInput({
    source,
    config: {
      markdown: markdownServices,
      references: { ...referenceCodec, label: item => item.label, normalize }
    }
  })
  await wrapper.setProps({ markdown: true })
  const editor = getEditor(wrapper)
  const end = source.length
  wrapper.vm.setSelection({ from: end, to: end })
  wrapper.vm.insertText('!', { focus: false })
  await nextTick()

  expect(lastValue(wrapper)).toBe(source + '!')
  expect(wrapper.vm.getSelection()).toEqual({ from: end + 1, to: end + 1 })
  expect(wrapper.find('.markdown-input-strong').exists()).toBe(false)
  expect(wrapper.emitted('error')).toHaveLength(1)
  expect(normalize).not.toHaveBeenCalled()

  undo(editor.state, editor.view.dispatch)
  expect(wrapper.vm.getSnapshot().value).toBe(source)
  expect(wrapper.find('.markdown-input-strong').exists()).toBe(true)
  redo(editor.state, editor.view.dispatch)
  expect(wrapper.vm.getSnapshot().value).toBe(source + '!')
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
  await wrapper.setProps({ markdown: true })
  const editor = getEditor(wrapper)
  wrapper.vm.setSelection({ from: 8, to: 8 })
  editor.view.dom.dispatchEvent(
    new CompositionEvent('compositionstart', { bubbles: true })
  )
  editor.view.dispatch(editor.state.tr.insertText('語'))
  expect(analyze).toHaveBeenCalledOnce()

  editor.view.dom.dispatchEvent(
    new CompositionEvent('compositionend', { bubbles: true })
  )
  await vi.waitFor(() => expect(wrapper.emitted('error')).toHaveLength(1))
  expect(wrapper.vm.getSnapshot().value).toBe('**bold**語')
  expect(wrapper.vm.getSelection()).toEqual({ from: 9, to: 9 })
  expect(wrapper.find('.markdown-input-strong').exists()).toBe(false)

  editor.view.dispatch(editor.state.tr.delete(9, 10))
  expect(wrapper.find('.markdown-input-strong').exists()).toBe(true)
  expect(wrapper.vm.getSelection()).toEqual({ from: 8, to: 8 })
})

it('normalizes initial references in source mode without involving codec parsing or undo', async () => {
  const wrapper = await makeInput({
    source: '`' + embedded + '`',
    config: {
      markdown: markdownServices,
      references: {
        ...referenceCodec,
        label: item => item.label,
        normalize: (_parts, analysis) =>
          analysis ? [{ index: 1, text: '@alice' }] : []
      }
    }
  })
  const editor = getEditor(wrapper)
  expect(wrapper.vm.getSnapshot().value).toBe('`@alice`')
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
      references: { ...referenceCodec, label: item => item.label, normalize }
    }
  })
  await wrapper.setProps({ markdown: true })
  wrapper.vm.setSelection({ from: 3, to: 3 })
  wrapper.vm.insertLineBreak()
  await nextTick()

  expect(wrapper.vm.getSnapshot().value).toBe('- ' + embedded + '\n')
  expect(normalize).not.toHaveBeenCalled()
  expect(analyze).toHaveBeenCalledTimes(2)
  expect(wrapper.emitted('error')).toEqual([[failure], [failure]])

  failed = false
  wrapper.vm.refreshMarkdown()
  expect(analyze).toHaveBeenCalledTimes(3)
  expect(normalize).toHaveBeenCalledOnce()
  expect(wrapper.vm.getSelection()).toEqual({ from: 4, to: 4 })
})

it('keeps a failed preview as editable source and updates only changed widget results', async () => {
  let stamp = 'a'
  const render = vi.fn(() => stamp)
  const wrapper = await makeInput({
    source: ':test: tail',
    config: { markdown: { ...markdownServices, render } }
  })
  await wrapper.setProps({ markdown: true })
  const widget = () => wrapper.get('.markdown-input-rendered')
  const initial = widget().element
  wrapper.vm.setSelection({ from: 11, to: 11 })
  wrapper.vm.insertText('!', { focus: false })
  expect(widget().element).toBe(initial)

  stamp = 'b'
  wrapper.vm.insertText('?', { focus: false })
  expect(widget().text()).toBe('b')
  const failure = new Error('invalid widget')
  render.mockImplementationOnce(() => {
    throw failure
  })
  wrapper.vm.refreshMarkdown()
  await nextTick()
  expect(wrapper.find('.markdown-input-hidden').exists()).toBe(false)
  expect(wrapper.emitted('error')).toEqual([[failure]])
  expect(wrapper.vm.getSnapshot().value).toBe(':test: tail!?')

  wrapper.vm.setSelection({ from: 12, to: 12 })
  expect(wrapper.find('.markdown-input-rendered').exists()).toBe(false)
  expect(wrapper.emitted('error')).toHaveLength(1)

  stamp = 'c'
  wrapper.vm.refreshMarkdown()
  expect(widget().text()).toBe('c')
})
