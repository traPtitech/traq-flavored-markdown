import {
  JsonBoundaryError,
  encodeJson
} from '@traq-flavored-markdown/core/validation'

import { maxMessageBytes } from '../generated/artifact.js'
import { MarkdownError } from './errors.js'

const maxRequestDepth = 256

/** Capture wire values once so preparation and recovery never read caller-owned options again. */
export function snapshotConfiguration(
  options: unknown,
  byteLimit: number = maxMessageBytes
): unknown {
  return JSON.parse(encodeRequest(options, byteLimit))
}

/** The host boundary selects wire semantics and maps shared diagnostics to SDK errors. */
export function encodeRequest(value: unknown, byteLimit: number): string {
  const limits = {
    bytes: byteLimit,
    depth: maxRequestDepth,
    values: byteLimit + 1
  }

  try {
    return encodeJson(value, limits)
  } catch (cause) {
    if (!(cause instanceof JsonBoundaryError)) throw cause

    const { reason, message, path } = cause

    if (reason === 'bytes' || reason === 'depth' || reason === 'values') {
      throw new MarkdownError(
        {
          code: 'resource_limit',
          resource: reason === 'bytes' ? 'input_bytes' : `request_${reason}`,
          limit: limits[reason],
          message,
          path
        },
        undefined,
        cause
      )
    }

    throw new MarkdownError(
      {
        code: reason === 'unicode' ? 'invalid_utf8' : 'invalid_request',
        message,
        path
      },
      undefined,
      cause
    )
  }
}
