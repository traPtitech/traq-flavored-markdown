// Generated from Rust node payload types. Do not edit.
import {
  type DeepReadonly,
  createDocumentSchema,
  defineNode
} from '@traq-flavored-markdown/core'
import {
  arrayOf,
  boolean,
  fields,
  nullable,
  oneOf,
  string
} from '@traq-flavored-markdown/core/validation'

// Generated from Rust contracts. Do not edit.
export type Blockquote = Record<string, never>

export type CodeBlock = {
  fenced: boolean
  /**
   * Decoded CommonMark info string. Authored notation remains in the source span.
   */
  info: string
  literal: string
}

export type Emphasis = Record<string, never>

export type Hardbreak = Record<string, never>

export type Heading = {
  level: number
}

export type HtmlBlock = {
  literal: string
}

export type HtmlInline = {
  literal: string
}

export type Image = {
  destination: string
  labelSource: string
  title: string | null
}

export type InlineCode = {
  literal: string
}

export type Link = {
  destination: LinkDestination
  form: LinkForm
  title: string | null
}

export type LinkDestination = {
  kind: LinkDestinationKind
  url: string
}

export type LinkDestinationKind =
  'absolute' | 'relative' | 'schemeRelative' | 'bareDomain' | 'email'

export type LinkForm = 'explicit' | 'autolink' | 'linkify'

export type List = {
  kind: ListKind
  tight: boolean
}

export type BulletMarker = '-' | '+' | '*'

export type ListKind =
  | {
      delimiter: OrderedDelimiter
      start: number
      type: 'ordered'
    }
  | {
      marker: BulletMarker
      type: 'bullet'
    }

export type OrderedDelimiter = 'period' | 'parenthesis'

export type ListItem = Record<string, never>

export type Paragraph = Record<string, never>

export type Softbreak = Record<string, never>

export type Strong = Record<string, never>

export type Text = {
  value: string
}

export type ThematicBreak = {
  marker: string
}

export const contractValues = Object.freeze({
  LinkDestinationKind: Object.freeze([
    'absolute',
    'relative',
    'schemeRelative',
    'bareDomain',
    'email'
  ] as const),
  LinkForm: Object.freeze(['explicit', 'autolink', 'linkify'] as const),
  BulletMarker: Object.freeze(['-', '+', '*'] as const),
  OrderedDelimiter: Object.freeze(['period', 'parenthesis'] as const)
})

export const arrayLimits = Object.freeze({})

export type NodeVariant =
  | { kind: 'commonmark.blockquote'; data: Blockquote }
  | { kind: 'commonmark.code_block'; data: CodeBlock }
  | { kind: 'commonmark.emphasis'; data: Emphasis }
  | { kind: 'commonmark.hardbreak'; data: Hardbreak }
  | { kind: 'commonmark.heading'; data: Heading }
  | { kind: 'commonmark.html_block'; data: HtmlBlock }
  | { kind: 'commonmark.html_inline'; data: HtmlInline }
  | { kind: 'commonmark.image'; data: Image }
  | { kind: 'commonmark.inline_code'; data: InlineCode }
  | { kind: 'commonmark.link'; data: Link }
  | { kind: 'commonmark.list'; data: List }
  | { kind: 'commonmark.list_item'; data: ListItem }
  | { kind: 'commonmark.paragraph'; data: Paragraph }
  | { kind: 'commonmark.softbreak'; data: Softbreak }
  | { kind: 'commonmark.strong'; data: Strong }
  | { kind: 'commonmark.text'; data: Text }
  | { kind: 'commonmark.thematic_break'; data: ThematicBreak }

function validateBlockquote(value: unknown): value is Blockquote {
  return ((value: unknown) => fields(value, {}, {}))(value)
}

function validateCodeBlock(value: unknown): value is CodeBlock {
  return ((value: unknown) =>
    fields(value, { fenced: boolean, info: string, literal: string }, {}))(
    value
  )
}

function validateEmphasis(value: unknown): value is Emphasis {
  return ((value: unknown) => fields(value, {}, {}))(value)
}

function validateHardbreak(value: unknown): value is Hardbreak {
  return ((value: unknown) => fields(value, {}, {}))(value)
}

function validateHeading(value: unknown): value is Heading {
  return ((value: unknown) =>
    fields(
      value,
      {
        level: (value: unknown) =>
          typeof value === 'number' &&
          Number.isInteger(value) &&
          value >= 1 &&
          value <= 6
      },
      {}
    ))(value)
}

function validateHtmlBlock(value: unknown): value is HtmlBlock {
  return ((value: unknown) => fields(value, { literal: string }, {}))(value)
}

function validateHtmlInline(value: unknown): value is HtmlInline {
  return ((value: unknown) => fields(value, { literal: string }, {}))(value)
}

function validateImage(value: unknown): value is Image {
  return ((value: unknown) =>
    fields(
      value,
      { destination: string, labelSource: string, title: nullable(string) },
      {}
    ))(value)
}

function validateInlineCode(value: unknown): value is InlineCode {
  return ((value: unknown) => fields(value, { literal: string }, {}))(value)
}

function validateLink(value: unknown): value is Link {
  return ((value: unknown) =>
    fields(
      value,
      {
        destination: validateLinkDestination,
        form: validateLinkForm,
        title: nullable(string)
      },
      {}
    ))(value)
}

function validateLinkDestination(value: unknown): boolean {
  return ((value: unknown) =>
    fields(value, { kind: validateLinkDestinationKind, url: string }, {}))(
    value
  )
}

function validateLinkDestinationKind(value: unknown): boolean {
  return oneOf(
    'absolute',
    'relative',
    'schemeRelative',
    'bareDomain',
    'email'
  )(value)
}

function validateLinkForm(value: unknown): boolean {
  return oneOf('explicit', 'autolink', 'linkify')(value)
}

function validateList(value: unknown): value is List {
  return ((value: unknown) =>
    fields(value, { kind: validateListKind, tight: boolean }, {}))(value)
}

function validateBulletMarker(value: unknown): boolean {
  return oneOf('-', '+', '*')(value)
}

function validateListKind(value: unknown): boolean {
  return ((value: unknown) =>
    [
      (value: unknown) =>
        fields(
          value,
          {
            delimiter: validateOrderedDelimiter,
            start: (value: unknown) =>
              typeof value === 'number' &&
              Number.isInteger(value) &&
              value >= 0 &&
              value <= 999999999,
            type: oneOf('ordered')
          },
          {}
        ),
      (value: unknown) =>
        fields(
          value,
          { marker: validateBulletMarker, type: oneOf('bullet') },
          {}
        )
    ].filter(check => check(value)).length === 1)(value)
}

function validateOrderedDelimiter(value: unknown): boolean {
  return oneOf('period', 'parenthesis')(value)
}

function validateListItem(value: unknown): value is ListItem {
  return ((value: unknown) => fields(value, {}, {}))(value)
}

function validateParagraph(value: unknown): value is Paragraph {
  return ((value: unknown) => fields(value, {}, {}))(value)
}

function validateSoftbreak(value: unknown): value is Softbreak {
  return ((value: unknown) => fields(value, {}, {}))(value)
}

function validateStrong(value: unknown): value is Strong {
  return ((value: unknown) => fields(value, {}, {}))(value)
}

function validateText(value: unknown): value is Text {
  return ((value: unknown) => fields(value, { value: string }, {}))(value)
}

function validateThematicBreak(value: unknown): value is ThematicBreak {
  return ((value: unknown) => fields(value, { marker: string }, {}))(value)
}

export const names = Object.freeze({
  Blockquote: 'commonmark.blockquote',
  CodeBlock: 'commonmark.code_block',
  Emphasis: 'commonmark.emphasis',
  Hardbreak: 'commonmark.hardbreak',
  Heading: 'commonmark.heading',
  HtmlBlock: 'commonmark.html_block',
  HtmlInline: 'commonmark.html_inline',
  Image: 'commonmark.image',
  InlineCode: 'commonmark.inline_code',
  Link: 'commonmark.link',
  List: 'commonmark.list',
  ListItem: 'commonmark.list_item',
  Paragraph: 'commonmark.paragraph',
  Softbreak: 'commonmark.softbreak',
  Strong: 'commonmark.strong',
  Text: 'commonmark.text',
  ThematicBreak: 'commonmark.thematic_break'
} as const)

export const definitions = Object.freeze({
  Blockquote: defineNode({
    kind: names.Blockquote,
    data: validateBlockquote,
    structure: {
      role: 'block',
      children: { kind: 'roles', roles: ['block'], nonempty: false }
    }
  }),
  CodeBlock: defineNode({
    kind: names.CodeBlock,
    data: validateCodeBlock,
    structure: { role: 'block', children: { kind: 'leaf' } }
  }),
  Emphasis: defineNode({
    kind: names.Emphasis,
    data: validateEmphasis,
    structure: {
      role: 'inline',
      children: { kind: 'roles', roles: ['inline'], nonempty: false }
    }
  }),
  Hardbreak: defineNode({
    kind: names.Hardbreak,
    data: validateHardbreak,
    structure: { role: 'inline', children: { kind: 'leaf' } }
  }),
  Heading: defineNode({
    kind: names.Heading,
    data: validateHeading,
    structure: {
      role: 'block',
      children: { kind: 'roles', roles: ['inline'], nonempty: false }
    }
  }),
  HtmlBlock: defineNode({
    kind: names.HtmlBlock,
    data: validateHtmlBlock,
    structure: { role: 'block', children: { kind: 'leaf' } }
  }),
  HtmlInline: defineNode({
    kind: names.HtmlInline,
    data: validateHtmlInline,
    structure: { role: 'inline', children: { kind: 'leaf' } }
  }),
  Image: defineNode({
    kind: names.Image,
    data: validateImage,
    structure: {
      role: 'inline',
      children: { kind: 'roles', roles: ['inline'], nonempty: false }
    }
  }),
  InlineCode: defineNode({
    kind: names.InlineCode,
    data: validateInlineCode,
    structure: { role: 'inline', children: { kind: 'leaf' } }
  }),
  Link: defineNode({
    kind: names.Link,
    data: validateLink,
    structure: {
      role: 'inline',
      children: { kind: 'roles', roles: ['inline'], nonempty: false }
    }
  }),
  List: defineNode({
    kind: names.List,
    data: validateList,
    structure: {
      role: 'block',
      children: {
        kind: 'types',
        types: ['commonmark.list_item'],
        nonempty: true
      }
    }
  }),
  ListItem: defineNode({
    kind: names.ListItem,
    data: validateListItem,
    structure: {
      role: 'structural',
      children: { kind: 'roles', roles: ['block'], nonempty: false },
      parents: ['commonmark.list']
    }
  }),
  Paragraph: defineNode({
    kind: names.Paragraph,
    data: validateParagraph,
    structure: {
      role: 'block',
      children: { kind: 'roles', roles: ['inline'], nonempty: false }
    }
  }),
  Softbreak: defineNode({
    kind: names.Softbreak,
    data: validateSoftbreak,
    structure: { role: 'inline', children: { kind: 'leaf' } }
  }),
  Strong: defineNode({
    kind: names.Strong,
    data: validateStrong,
    structure: {
      role: 'inline',
      children: { kind: 'roles', roles: ['inline'], nonempty: false }
    }
  }),
  Text: defineNode({
    kind: names.Text,
    data: validateText,
    structure: { role: 'inline', children: { kind: 'leaf' } }
  }),
  ThematicBreak: defineNode({
    kind: names.ThematicBreak,
    data: validateThematicBreak,
    structure: { role: 'block', children: { kind: 'leaf' } }
  })
})

export const schema = createDocumentSchema<NodeVariant>({
  definitions: Object.values(definitions)
})

// Check this payload only; children can still contain unknown nodes.
export function isKnownNode<T extends { kind: string; data: unknown }>(
  node: T
): node is T & DeepReadonly<NodeVariant> {
  return schema.isKnownNode(node)
}
