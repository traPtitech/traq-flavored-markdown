import { expect, test } from 'bun:test'

import { initialViewerState, viewerReducer } from './state.ts'

test('unchanged filters, normalized pages and presentation changes keep the active request', () => {
  for (const action of [
    { type: 'profile', profile: 'render' },
    { type: 'search' },
    { type: 'category', category: 'all' },
    { type: 'review', only: false },
    { type: 'whitespace', ignore: false },
    { type: 'case', ignore: false },
    { type: 'htmlSerialization', ignore: false },
    { type: 'bots', exclude: false },
    { type: 'page', page: 99, totalPages: 1 },
    { type: 'draft', text: 'not submitted' },
    { type: 'output', view: 'raw' }
  ] as const) {
    expect(viewerReducer(initialViewerState, action).query).toBe(
      initialViewerState.query
    )
  }

  const draft = viewerReducer(initialViewerState, {
    type: 'draft',
    text: 'needle'
  })

  const reset = viewerReducer(draft, { type: 'profile', profile: 'render' })
  expect(reset.searchDraft).toBe('')
  expect(reset.query).toBe(draft.query)

  const searched = viewerReducer(draft, { type: 'search' })
  expect(searched.query).not.toBe(draft.query)
  expect(viewerReducer(searched, { type: 'search' })).toBe(searched)
})

test('category and review transitions reset the page while retaining the other query dimensions', () => {
  const paged = viewerReducer(initialViewerState, {
    type: 'page',
    page: 3,
    totalPages: 4
  })

  const selected = viewerReducer(paged, { type: 'category', category: 'image' })
  expect(selected.query.page).toBe(1)
  expect(selected.query.category).toBe('image')

  const review = viewerReducer(
    { ...selected, query: { ...selected.query, page: 2 } },
    { type: 'review', only: true }
  )

  expect(review.query).toEqual({ ...selected.query, onlyReview: true, page: 1 })
})

test('out-of-range page input becomes the navigation state, not only the displayed result', () => {
  const first = viewerReducer(initialViewerState, {
    type: 'page',
    page: 99,
    totalPages: 1
  })

  expect(first.query.page).toBe(1)

  expect(
    viewerReducer(first, {
      type: 'page',
      page: first.query.page - 1,
      totalPages: 1
    }).query.page
  ).toBe(1)

  for (const page of [NaN, Infinity, -4]) {
    expect(
      viewerReducer(first, { type: 'page', page, totalPages: 3 }).query.page
    ).toBe(1)
  }

  expect(
    viewerReducer(first, { type: 'page', page: 2.9, totalPages: 3 }).query.page
  ).toBe(2)
})

test('search, profile, and filter changes reset pagination as one state transition', () => {
  let state = viewerReducer(initialViewerState, {
    type: 'page',
    page: 3,
    totalPages: 4
  })

  state = viewerReducer(state, { type: 'draft', text: 'find me' })
  expect(state.query.search).toBe('')
  expect(state.query.page).toBe(3)
  state = viewerReducer(state, { type: 'search' })

  expect(state.query).toEqual({
    ...initialViewerState.query,
    search: 'find me'
  })

  state = viewerReducer(state, { type: 'page', page: 2, totalPages: 4 })
  state = viewerReducer(state, { type: 'whitespace', ignore: true })
  expect(state.query.page).toBe(1)
  state = viewerReducer(state, { type: 'page', page: 2, totalPages: 4 })
  state = viewerReducer(state, { type: 'case', ignore: true })
  expect(state.query.page).toBe(1)
  state = viewerReducer(state, { type: 'profile', profile: 'plainText' })
  expect(state.searchDraft).toBe('')

  expect(state.query).toEqual({
    ...initialViewerState.query,
    profile: 'plainText',
    ignoreWhitespace: true,
    ignoreCase: true
  })
})
