import { diffStringsRaw } from 'jest-diff'

import type {
  Classification,
  ClassificationId
} from '../../protocol/classification.ts'
import type { DifferenceRow } from '../../protocol/comparison.ts'

function distance(before: string, after: string) {
  if (before === after) return 0

  let start = 0,
    end = 0

  const length = Math.min(before.length, after.length)
  while (start < length && before[start] === after[start]) start++

  while (
    end < length - start &&
    before[before.length - end - 1] === after[after.length - end - 1]
  ) {
    end++
  }

  before = before.slice(start, before.length - end)
  after = after.slice(start, after.length - end)
  // Avoid quadratic diffs on long messages. A separate pass can still prove equality.
  if (before.length + after.length > 12000) return Infinity

  return diffStringsRaw(before, after, false).reduce(
    (sum, part) => sum + (part[0] ? part[1].length : 0),
    0
  )
}

type Tags = ClassificationId | readonly ClassificationId[]

/** Each accepted rewrite becomes the input for the next rule. */
export class ClassificationPass {
  private readonly tags = new Set<ClassificationId>()
  private currentDistance?: number
  private left: string
  private right: string
  skipped = false

  constructor(
    private readonly original: DifferenceRow,
    readonly origin: string | undefined,
    private readonly retry: boolean
  ) {
    this.left = original.before.value
    this.right = original.after.value
  }

  get source() {
    return this.original.source
  }

  get inline() {
    return this.original.profile === 'inline'
  }

  get before() {
    return this.left
  }

  get after() {
    return this.right
  }

  get row(): DifferenceRow {
    return {
      ...this.original,
      before: { kind: this.original.before.kind, value: this.left },
      after: { kind: this.original.after.kind, value: this.right }
    }
  }

  get result(): Classification {
    return {
      tags: [...this.tags],
      complete: this.left === this.right && this.tags.size > 0
    }
  }

  record(tag: ClassificationId) {
    this.tags.add(tag)
  }

  rewriteBoth(
    tag: ClassificationId,
    rewrite: (value: string) => string | undefined
  ) {
    return this.apply(tag, rewrite(this.left), rewrite(this.right))
  }

  rewriteBefore(tag: ClassificationId, value: string | undefined) {
    return this.apply(tag, value, this.right)
  }

  apply(
    tags: Tags,
    left: string | undefined,
    right: string | undefined
  ): boolean {
    if (
      left === undefined ||
      right === undefined ||
      (left === this.left && right === this.right)
    ) {
      return false
    }

    const next = distance(left, right)
    const current = (this.currentDistance ??= distance(this.left, this.right))
    const unmeasured = next === Infinity && current === Infinity
    if (unmeasured) this.skipped = true

    if (next >= current && !(this.retry && unmeasured)) return false

    if (typeof tags === 'string') {
      this.record(tags)
    } else {
      for (const tag of tags) this.record(tag)
    }

    this.left = left
    this.right = right
    this.currentDistance = next
    return true
  }
}
