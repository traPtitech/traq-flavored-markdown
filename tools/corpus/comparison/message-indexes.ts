import path from 'node:path'

import { writeJson } from '../infrastructure/files.ts'
import { readLines } from '../infrastructure/jsonl.ts'
import { type AuthorIndex, sourceAuthorKind } from '../protocol/authors.ts'
import { type ComparisonPlan, sourceSchema } from '../protocol/comparison.ts'
import { isMessageId } from '../protocol/message-id.ts'
import {
  array,
  digest,
  enumeration,
  nonempty,
  object,
  parse,
  string
} from '../protocol/schema.ts'

export const authorIndexFile = 'authors.json'
export const messageIdIndexFile = 'message-ids.json'

const messageIdIndexSchema = object('MessageIdIndex', {
  format: enumeration('MessageIdIndexFormat', ['1']),
  runId: nonempty,
  corpusSha256: digest,
  ids: array(string)
})

/** Align report metadata with measured input indices, including warmup rows. */
export async function writeMessageIndexes(plan: ComparisonPlan) {
  const kinds: string[] = []
  const ids: string[] = []
  let hasMessageIds = false

  for await (const line of readLines(plan.corpus)) {
    if (kinds.length >= plan.max) break

    const source: Record<string, unknown> = parse(
      sourceSchema,
      JSON.parse(line)
    )
    const { messageId } = source
    if (messageId !== undefined && !isMessageId(messageId)) {
      throw new Error('Invalid source messageId')
    }

    kinds.push(sourceAuthorKind(source))
    ids.push(messageId ?? '')
    hasMessageIds ||= messageId !== undefined
  }

  const identity = {
    format: '1' as const,
    runId: plan.runId,
    corpusSha256: plan.corpusSha256
  }

  const authors: AuthorIndex = { ...identity, kinds: kinds.join('') }
  await writeJson(path.join(plan.output, authorIndexFile), authors)

  if (hasMessageIds) {
    await writeJson(path.join(plan.output, messageIdIndexFile), {
      ...identity,
      ids
    })
  }

  return authors
}

export async function readMessageIds(plan: ComparisonPlan, messages: number) {
  const index = parse(
    messageIdIndexSchema,
    await Bun.file(path.join(plan.output, messageIdIndexFile)).json()
  )

  if (index.runId !== plan.runId || index.corpusSha256 !== plan.corpusSha256) {
    throw new Error('Message ID index belongs to a different comparison run')
  }

  if (index.ids.length !== messages) {
    throw new Error('Message ID index message counts mismatch')
  }

  if (index.ids.some(id => id !== '' && !isMessageId(id))) {
    throw new Error('Invalid message ID index')
  }

  return index.ids
}
