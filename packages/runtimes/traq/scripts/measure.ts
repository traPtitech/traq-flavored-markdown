import { getHeapStatistics } from 'node:v8'

function median(values: number[]) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!
}

export function measure(
  label: string,
  iterations: number,
  run: () => number,
  { warmup = 3 * iterations, samples = 7 } = {}
) {
  const times: number[] = []
  const allocations: number[] = []
  let checksum = 0

  for (let i = 0; i < warmup; i++) checksum += run()

  for (let trial = 0; trial < samples; trial++) {
    const before = allocatedBytes()
    const start = performance.now()

    for (let i = 0; i < iterations; i++) checksum += run()

    const duration = performance.now() - start
    times.push(duration / iterations)

    if (before !== undefined) {
      allocations.push(
        (getHeapStatistics().total_allocated_bytes - before) / iterations
      )
    }
  }

  const memory = allocations.length
    ? [Math.round(median(allocations)), 'bytes/call']
    : []

  console.log(
    label,
    median(times).toFixed(3),
    'ms/call',
    ...memory,
    'checksum',
    checksum
  )
}

// Bun runs on JavaScriptCore. Only Node exposes the V8 allocation counter.
function allocatedBytes() {
  if (!process.versions.bun) return getHeapStatistics().total_allocated_bytes
}
