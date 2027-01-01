import { expect, test } from 'bun:test'

import {
  type MountTarget,
  createPresentationAdapters,
  dom,
  trustedHTML
} from '../src/adapters/index.js'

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

test('HTML policies reject promises before returning direct or mountable output', () => {
  const policy = { createHTML: () => Promise.reject(new Error('async policy')) }

  // @ts-expect-error JavaScript callers may supply asynchronous policies.
  expect(() => trustedHTML(policy)('text')).toThrow(
    /policies must be synchronous/
  )
  // @ts-expect-error A policy result must also be synchronous inside mounted content.
  expect(() => dom({ policy })('text')).toThrow(/policies must be synchronous/)
})

test('asynchronous hooks and cleanups fail without retaining a mount', () => {
  const element = host()
  const view = dom()
    .onMount(() => () => Promise.reject(new Error('late cleanup')))
    // @ts-expect-error A mount must supply its cleanup synchronously.
    .onMount(() => Promise.reject(new Error('late hook')))

  let failure: unknown
  try {
    view('broken').mount(element)
  } catch (error) {
    failure = error
  }

  if (!(failure instanceof AggregateError)) {
    throw new Error('Expected both failures')
  }

  expect(failure.errors.map(String)).toEqual([
    'TypeError: Mount hooks must be synchronous',
    'TypeError: Mount cleanup must be synchronous'
  ])
  expect(element.innerHTML).toBe('')
  dom()('recovered').mount(element).dispose()
})

test('reentrant cleanup cannot replace the next owner or leave the host locked', () => {
  const element = host()
  const render = dom()
  const prior = render
    .onMount(() => () => {
      render('nested').mount(element)
    })('old')
    .mount(element)

  expect(() => render('replacement').mount(element)).toThrow(/remount/)
  expect(element.innerHTML).toBe('')

  const next = render('new').mount(element)
  prior.dispose()
  expect(element.innerHTML).toBe('new')
  next.dispose()
})

test('host removal errors preserve hook cleanup failures', () => {
  const element = host()
  const cleanupError = new Error('cleanup')
  const removalError = new Error('removal')
  element.replaceChildren = () => {
    throw removalError
  }

  const mounted = dom()
    .onMount(() => () => {
      throw cleanupError
    })('content')
    .mount(element)
  let failure: unknown

  try {
    mounted.dispose()
  } catch (error) {
    failure = error
  }

  if (!(failure instanceof AggregateError)) {
    throw new Error('Expected both failures')
  }

  expect(failure.errors).toEqual([cleanupError, removalError])
  mounted.dispose()
})

test('presentation factories run once and mounting is scoped to the selected serializer', () => {
  const events: string[] = []
  const adapters = createPresentationAdapters({
    createHighlighter({ preClass }) {
      events.push(preClass)
      return () => undefined
    },
    createMathRenderer(options) {
      const view = options ? 'condensed' : 'standard'
      events.push(view)
      return {
        html: () => 'html',
        dom: {
          render: () => 'placeholder',
          onMount() {
            events.push('mount ' + view)
            return () => {
              events.push('dispose ' + view)
            }
          }
        }
      }
    }
  })

  const base = dom().onMount(() => {
    events.push('host')
  })

  const first = adapters.dom(base)
  const second = adapters.dom(base)

  expect(first.code).toBe(adapters.html.code)
  expect(first.math).toBe(second.math)
  expect(first.math.render).not.toBe(adapters.html.math.render)
  expect(events).toEqual(['traq-code traq-lang', 'standard', 'condensed'])

  events.length = 0
  const element = host()
  first.serialize('first').mount(element)
  base('next').mount(element).dispose()

  expect(events).toEqual([
    'host',
    'mount standard',
    'mount condensed',
    'dispose condensed',
    'dispose standard',
    'host'
  ])
})
