const keywords = new Set(
  'as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while'.split(
    ' '
  )
)

export function packageName(path: string) {
  return 'jp.traq.markdown.' + path.split('.').map(kotlinIdentifier).join('.')
}

export function kotlinIdentifier(name: string) {
  if (!/^[a-z][a-zA-Z0-9_]*$/.test(name)) {
    throw new Error('Invalid Kotlin identifier: ' + name)
  }

  return keywords.has(name) ? '`' + name + '`' : name
}

// Generated declarations and nested variants share scope with unqualified host types.
const hostTypes = new Set([
  'Boolean',
  'Double',
  'Int',
  'List',
  'Long',
  'String',
  'JvmInline',
  'OptIn',
  'Serializable',
  'SerialName',
  'Children',
  'DocumentBuilder',
  'DocumentSchema',
  'Payload',
  'Span',
  'BooleanShape',
  'Choice',
  'DoubleShape',
  'Enumeration',
  'IntShape',
  'ArrayShape',
  'ListShape',
  'SnapshotList',
  'SnapshotListShape',
  'LongShape',
  'NullableShape',
  'StringShape'
])

export const typeName = (name: string) =>
  hostTypes.has(name) ? 'Markdown' + name : name

export function checkKotlinNames(names: string[], scope: string) {
  const seen = new Set<string>()

  for (const name of names) {
    if (seen.has(name)) {
      throw new Error(`Conflicting Kotlin ${scope}: ${name}`)
    }

    seen.add(name)
  }
}

const markers = new Map([
  ['+', 'PLUS'],
  ['-', 'DASH'],
  ['*', 'ASTERISK']
])

export function enumName(value: string) {
  const name =
    markers.get(value) ??
    value
      .replace(/([a-z])([A-Z])/g, '$1_$2')
      .replaceAll('-', '_')
      .toUpperCase()
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) {
    throw new Error('Invalid Kotlin enum value: ' + value)
  }

  return name
}

export function variantClass(tag: string) {
  const name = tag.replace(
    /(^|_)([a-z])/g,
    (_, prefix: string, letter: string) => letter.toUpperCase()
  )

  return typeName(name)
}
