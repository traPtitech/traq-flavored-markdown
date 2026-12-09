const messageIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

export const isMessageId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length === 36 &&
  messageIdPattern.test(value)
