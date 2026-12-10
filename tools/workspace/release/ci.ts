import { isRecord } from '../infrastructure/json.ts'

export type ReleaseSource = {
  repository: string
  branch: string
  revision: string
}

/** Query the latest run without a success filter so failed reruns stay visible. */
export async function verifyReleaseSource(
  source: ReleaseSource,
  token: string,
  request: (url: string, init: RequestInit) => Promise<Response> = fetch
) {
  const query = new URLSearchParams({
    head_sha: source.revision,
    branch: source.branch,
    event: 'push',
    per_page: '1'
  })

  const response = await request(
    `https://api.github.com/repos/${source.repository}/actions/workflows/ci.yml/runs?${query}`,
    {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28'
      }
    }
  )

  if (!response.ok) {
    throw new Error(`Cannot verify release CI: HTTP ${response.status}`)
  }

  const result: unknown = await response.json()
  const run: unknown =
    isRecord(result) && Array.isArray(result.workflow_runs)
      ? result.workflow_runs[0]
      : undefined

  if (
    !isRecord(run) ||
    run.head_sha !== source.revision ||
    run.head_branch !== source.branch ||
    run.event !== 'push' ||
    run.status !== 'completed' ||
    run.conclusion !== 'success' ||
    typeof run.html_url !== 'string'
  ) {
    throw new Error(
      `Release source ${source.revision} requires successful CI on ${source.branch}`
    )
  }

  return run.html_url
}
