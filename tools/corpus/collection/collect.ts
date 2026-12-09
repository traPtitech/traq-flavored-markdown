import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { createJsonlSink } from '../infrastructure/jsonl.ts'
import { isMessageId } from '../protocol/message-id.ts'
import { type Fetch, createApiClient } from './client.ts'
import { createMessageGateway } from './gateway.ts'
import { type SampleProgress, sampleMessages } from './sampling.ts'
import { observeSource } from './statistics.ts'

export type CollectionProgress = {
  channels: number
  messages: number
  requests: number
}

export type CollectionManifest = SampleProgress & {
  format: 1
  status: 'running' | 'complete' | 'failed'
  fetchedAt: string
  until: string
  maxMessages: number
  maxChannels: number
  perChannel: number
  channelOffset: number
  requests: number
  messages: number
  bytes: number
  lengths: Record<string, number>
  contains: Record<string, number>
  rawText: true
}

export async function collect({
  baseUrl,
  token,
  output,
  maxMessages = 100000,
  maxChannels = 10000,
  channelOffset = 0,
  perChannel = 2000,
  delayMs = 300,
  until = new Date().toISOString(),
  fetchImpl = fetch,
  progress = () => undefined
}: {
  baseUrl: string
  token: string
  output: string
  maxMessages?: number
  maxChannels?: number
  channelOffset?: number
  perChannel?: number
  delayMs?: number
  until?: string
  fetchImpl?: Fetch
  progress?: (value: CollectionProgress) => void
}): Promise<CollectionManifest> {
  for (const count of [maxMessages, maxChannels, perChannel]) {
    if (!Number.isSafeInteger(count) || count <= 0) {
      throw new Error('Sampling bounds must be positive integers')
    }
  }

  if (!Number.isSafeInteger(channelOffset) || channelOffset < 0) {
    throw new Error('Invalid channel offset')
  }

  if (
    !Number.isFinite(delayMs) ||
    delayMs < 0 ||
    !Number.isFinite(Date.parse(until))
  ) {
    throw new Error('Invalid delay or date')
  }

  const salt = crypto.getRandomValues(new Uint8Array(32))

  const anonymous = (id: string) =>
    new Bun.CryptoHasher('sha256', salt).update(id).digest('hex').slice(0, 24)

  const report: CollectionManifest = {
    format: 1,
    status: 'running',
    fetchedAt: new Date().toISOString(),
    until,
    maxMessages,
    maxChannels,
    perChannel,
    requests: 0,
    sampledChannels: 0,
    inaccessibleChannels: 0,
    messages: 0,
    bytes: 0,
    lengths: {},
    contains: {},
    rawText: true,
    channelOffset,
    availableChannels: 0
  }

  const client = createApiClient({
    baseUrl,
    token,
    delayMs,
    fetchImpl,
    requested: () => report.requests++
  })

  await mkdir(output, { recursive: true })
  const manifestPath = path.join(output, 'manifest.json')

  await writeFile(manifestPath, JSON.stringify(report, null, 2) + '\n', {
    mode: 0o600,
    flag: 'wx'
  })

  try {
    await using sink = await createJsonlSink(
      path.join(output, 'messages.jsonl')
    )

    for await (const message of sampleMessages(
      createMessageGateway(client),
      { maxMessages, maxChannels, channelOffset, perChannel, until },
      state => {
        report.availableChannels = state.availableChannels
        report.sampledChannels = state.sampledChannels
        report.inaccessibleChannels = state.inaccessibleChannels

        if (state.sampledChannels > 0 && state.sampledChannels % 10 === 0) {
          progress({
            channels: report.sampledChannels,
            messages: report.messages,
            requests: report.requests
          })
        }
      }
    )) {
      if (!isMessageId(message.id)) {
        throw new Error('Invalid message ID (body omitted)')
      }

      await sink.write({
        id: anonymous(message.id),
        channel: anonymous(message.channel),
        messageId: message.id,
        source: message.source,
        ...(message.isBot === undefined ? {} : { isBot: message.isBot }),
        syntaxVersion: 1
      })

      report.messages++

      report.bytes += observeSource(
        message.source,
        report.lengths,
        report.contains
      )
    }

    await sink.close()
    report.status = 'complete'
    return report
  } catch (error) {
    report.status = 'failed'
    throw error
  } finally {
    await writeFile(manifestPath, JSON.stringify(report, null, 2) + '\n', {
      mode: 0o600
    })
  }
}
