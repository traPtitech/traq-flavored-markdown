import { useEffect, useState } from 'react'

import type { Progress, Query, QueryResult } from '../data/query.ts'
import type { ReportRepository } from '../data/repository.ts'

type QueryState =
  | { status: 'loading'; progress?: Progress }
  | { status: 'ready'; result: QueryResult }
  | { status: 'failed'; message: string }

export function useReportQuery(
  repository: ReportRepository,
  query: Query
): QueryState {
  const [state, setState] = useState<{
    repository: ReportRepository
    query: Query
    value: QueryState
  }>()

  useEffect(() => {
    const controller = new AbortController()

    const publish = (value: QueryState) => {
      if (!controller.signal.aborted) setState({ repository, query, value })
    }

    void repository
      .query(query, controller.signal, progress =>
        publish({ status: 'loading', progress })
      )
      .then(result => publish({ status: 'ready', result }))
      .catch(error =>
        publish({
          status: 'failed',
          message: error instanceof Error ? error.message : String(error)
        })
      )

    return () => controller.abort()
  }, [repository, query])

  return state?.repository === repository && state.query === query
    ? state.value
    : { status: 'loading' }
}
