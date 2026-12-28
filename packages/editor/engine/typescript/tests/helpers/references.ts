import type {
  InputPart,
  ReferenceCodec
} from '@traq-flavored-markdown/editor-core'

// A test-host format deliberately independent of traQ's reference JSON.
export type TestReference = Readonly<{ key: string; label: string }>

export const encodeReference = (reference: TestReference) =>
  `[[item:${encodeURIComponent(JSON.stringify(reference))}]]`

export const parseInput = (source: string): InputPart<TestReference>[] => {
  const parts: InputPart<TestReference>[] = []
  let from = 0

  for (const match of source.matchAll(/\[\[item:([^\]]+)\]\]/g)) {
    const encoded = match[1]
    if (!encoded) continue

    const reference: unknown = JSON.parse(decodeURIComponent(encoded))
    if (
      !reference ||
      typeof reference !== 'object' ||
      !('key' in reference) ||
      typeof reference.key !== 'string' ||
      !('label' in reference) ||
      typeof reference.label !== 'string'
    ) {
      continue
    }

    if (from < match.index) {
      parts.push({ type: 'text', text: source.slice(from, match.index) })
    }

    parts.push({
      type: 'reference',
      reference: { key: reference.key, label: reference.label },
      originalSource: match[0]
    })

    from = match.index + match[0].length
  }

  if (from < source.length) {
    parts.push({ type: 'text', text: source.slice(from) })
  }

  return parts
}

export const serializeInput = (parts: readonly InputPart<TestReference>[]) =>
  parts
    .map(part =>
      part.type === 'text'
        ? part.text
        : (part.originalSource ?? encodeReference(part.reference))
    )
    .join('')

export const partsToDisplayText = (
  parts: readonly InputPart<TestReference>[],
  label = (reference: TestReference) => reference.label
) =>
  parts
    .map(part => (part.type === 'text' ? part.text : label(part.reference)))
    .join('')

export const referenceCodec: ReferenceCodec<TestReference> = {
  *scan(source) {
    let from = 0

    for (const part of parseInput(source)) {
      if (part.type === 'text') {
        from += part.text.length
        continue
      }

      const to = from + part.originalSource!.length
      yield { from, to, reference: part.reference }
      from = to
    }
  },
  encode: encodeReference
}
