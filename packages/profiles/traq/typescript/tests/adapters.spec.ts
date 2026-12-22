import { expect, test } from 'bun:test'

import { type MountTarget, dom, trustedHTML } from '../src/adapters/index.js'

function host() {
  return {
    innerHTML: '',
    querySelectorAll: () => [],
    replaceChildren() {
      this.innerHTML = ''
    }
  } as MountTarget
}

test('preserves policy values and calls the policy once for multiple mounts', () => {
  const inputs: string[] = []
  const policy = {
    createHTML(markup: string) {
      inputs.push(markup)
      return { markup }
    }
  }
  const markup = '<em>text</em>'
  const content = dom({ policy })(markup)
  const a = host()
  const b = host()
  const first = content.mount(a)
  const second = content.mount(b)

  expect(inputs).toEqual([markup])
  expect(a.innerHTML).toBe(content.html)
  expect(b.innerHTML).toBe(content.html)
  expect(content.html.markup).toBe(markup)
  expect(content.key).toBeUndefined()
  expect(trustedHTML(policy)(markup)).toEqual(content.html)
  expect(inputs).toEqual([markup, markup])

  first.dispose()
  expect(a.innerHTML).toBe('')
  expect(b.innerHTML).toBe(content.html)
  second.dispose()
})

test('keys distinguish changing policy results for the same input', () => {
  let suffix = ''
  const render = dom({ policy: { createHTML: input => input + suffix } })
  const plain = render('one')
  const hidden = dom({ policy: { createHTML: () => '' } })
  expect(hidden('one').key).not.toBe(hidden('two').key)
  suffix = '!'
  expect(render('one').key).not.toBe(plain.key)
  expect(render('one').key).toBe(render('one').key)
})

test('mount hooks are immutable and affect the reuse key', () => {
  const events: string[] = []
  const base = dom()
  const enhanced = base.onMount(() => {
    events.push('mount')
    return () => {
      events.push('cleanup')
    }
  })
  const a = enhanced('one')
  const b = enhanced('one')

  expect(a.key).toBe(b.key)
  expect(a.key).not.toBe(enhanced('two').key)
  expect(a.key).not.toBe(base('one').key)
  expect(a.key).not.toBe(base.onMount(() => undefined)('one').key)

  const element = host()
  const first = a.mount(element)
  const replacement = base('two').mount(element)
  first.dispose()
  expect(element.innerHTML).toBe('two')
  expect(events).toEqual(['mount', 'cleanup'])
  replacement.dispose()
  replacement.dispose()
  expect(element.innerHTML).toBe('')
})

test('partial mounts unwind in reverse order and leave a reusable host', () => {
  const events: string[] = []
  const element = host()
  const failure = new Error('failed')
  const render = dom()
    .onMount(() => ({
      dispose() {
        events.push('first')
      }
    }))
    .onMount(() => () => {
      events.push('second')
    })
    .onMount(() => {
      throw failure
    })

  expect(() => render('broken').mount(element)).toThrow(failure)
  expect(events).toEqual(['second', 'first'])
  expect(element.innerHTML).toBe('')
  const next = dom()('ok').mount(element)
  expect(element.innerHTML).toBe('ok')
  next.dispose()
})

test('a failed cleanup leaves no stale handle or pending effects', () => {
  const element = host()
  let calls = 0
  const render = dom()
    .onMount(() => () => {
      calls++
    })
    .onMount(() => () => {
      throw new Error('cleanup')
    })
  const mounted = render('one').mount(element)

  expect(() => mounted.dispose()).toThrow('cleanup')
  expect(calls).toBe(1)
  mounted.dispose()
  expect(calls).toBe(1)
  expect(element.innerHTML).toBe('')
})
