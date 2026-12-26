import type {
  Classification,
  ClassificationSelection
} from '../../protocol/classification.ts'
import type { FilterQuery } from '../../protocol/filters.ts'
import type { ProfileId, ReportRow } from '../../protocol/report.ts'

export type Query = Readonly<
  FilterQuery & {
    profile: ProfileId
    search: string
    excludeBots: boolean
    page: number
    category: ClassificationSelection
    onlyReview: boolean
  }
>

export const initialQuery: Query = {
  profile: 'render',
  search: '',
  ignoreWhitespace: false,
  ignoreCase: false,
  ignoreLinkedImages: false,
  ignoreHtmlSerialization: false,
  ignoreKatexErrors: false,
  ignoreLinkPolicy: false,
  ignoreNestedLinks: false,
  excludeBots: false,
  category: 'all',
  onlyReview: false,
  page: 1
}

export type ClassificationCounts = Record<
  string,
  { total: number; review: number }
>

export type QueryResult = {
  rows: ReportRow[]
  totalHits: number
  totalPages: number
  page: number
  filtered: boolean
  classifications: Classification[]
  classificationCounts: ClassificationCounts
}

export type Progress = { done: number; total: number }

export function normalizePage(page: number, totalPages: number) {
  return Math.min(
    Math.max(1, totalPages),
    Math.max(1, Number.isFinite(page) ? Math.floor(page) : 1)
  )
}
