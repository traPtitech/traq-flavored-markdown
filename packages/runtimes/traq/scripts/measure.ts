import { getHeapStatistics } from 'node:v8'

function median(values: number[]) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!
}

export function measure(label: string, iterations: number, run: () => number) {
  const times: number[] = []
  const allocations: number[] = []
  let checksum = 0

  for (let trial = 0; trial < 10; trial++) {
    const before = getHeapStatistics().total_allocated_bytes
    const start = performance.now()

    for (let i = 0; i < iterations; i++) checksum += run()

    const duration = performance.now() - start
    const allocated = getHeapStatistics().total_allocated_bytes - before

    if (trial >= 3) {
      times.push(duration / iterations)
      allocations.push(allocated / iterations)
    }
  }

  console.log(
    label,
    median(times).toFixed(3),
    'ms',
    Math.round(median(allocations)),
    'bytes',
    checksum
  )
}
