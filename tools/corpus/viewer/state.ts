import type { ClassificationSelection } from '../protocol/classification.ts'
import type { ProfileId } from '../protocol/report.ts'
import { type Query, initialQuery, normalizePage } from './data/query.ts'

export type OutputView = 'rendered' | 'raw'

type ViewerState = {
  query: Query
  searchDraft: string
  outputView: OutputView
}

export const initialViewerState: ViewerState = {
  query: initialQuery,
  searchDraft: '',
  outputView: 'rendered'
}

type ViewerAction =
  | { type: 'profile'; profile: ProfileId }
  | { type: 'draft'; text: string }
  | { type: 'search' }
  | { type: 'whitespace'; ignore: boolean }
  | { type: 'case'; ignore: boolean }
  | { type: 'htmlSerialization'; ignore: boolean }
  | { type: 'bots'; exclude: boolean }
  | { type: 'page'; page: number; totalPages: number }
  | { type: 'output'; view: OutputView }
  | { type: 'category'; category: ClassificationSelection }
  | { type: 'review'; only: boolean }

/** Query identity is the trigger for cancelling and starting a report request. */
function updateQuery(
  state: ViewerState,
  changes: Partial<Query>,
  searchDraft = state.searchDraft
): ViewerState {
  const patch = { page: 1, ...changes }
  const keys = Object.keys(patch) as (keyof Query)[]
  const changed = keys.some(key => patch[key] !== state.query[key])
  if (!changed && searchDraft === state.searchDraft) return state

  return {
    ...state,
    searchDraft,
    query: changed ? { ...state.query, ...patch } : state.query
  }
}

export function viewerReducer(
  state: ViewerState,
  action: ViewerAction
): ViewerState {
  switch (action.type) {
    case 'draft':
      return { ...state, searchDraft: action.text }

    case 'output':
      return { ...state, outputView: action.view }

    case 'profile':
      return updateQuery(state, { profile: action.profile, search: '' }, '')

    case 'search':
      return updateQuery(state, { search: state.searchDraft })

    case 'category':
      return updateQuery(state, { category: action.category })

    case 'review':
      return updateQuery(state, { onlyReview: action.only })

    case 'whitespace':
      return updateQuery(state, { ignoreWhitespace: action.ignore })

    case 'case':
      return updateQuery(state, { ignoreCase: action.ignore })

    case 'htmlSerialization':
      return updateQuery(state, { ignoreHtmlSerialization: action.ignore })

    case 'bots':
      return updateQuery(state, { excludeBots: action.exclude })

    case 'page':
      return updateQuery(state, {
        page: normalizePage(action.page, action.totalPages)
      })
  }
}
