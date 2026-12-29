import { referenceId } from './reference-id.js'

/** Match direct and group mentions by UUID, including those inside spoilers. */
export function mentionsUser(
  references: {
    readonly mentions: readonly string[]
    readonly groupMentions: readonly string[]
  },
  userId: string,
  groupIds: readonly string[]
): boolean {
  const user = referenceId(userId)
  if (user && references.mentions.some(id => referenceId(id) === user)) {
    return true
  }

  if (!references.groupMentions.length || !groupIds.length) return false

  const mentioned = new Set<string>()

  for (const value of references.groupMentions) {
    const id = referenceId(value)
    if (id) mentioned.add(id)
  }

  return groupIds.some(value => {
    const id = referenceId(value)
    return id !== undefined && mentioned.has(id)
  })
}
