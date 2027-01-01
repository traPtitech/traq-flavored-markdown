/** A half-open UTF-8 byte range in the original source. */
export interface Span {
  start: number
  end: number
}

export interface NodeVariant {
  kind: string
  data: unknown
}

export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T

declare const snapshotNode: unique symbol

/** A read-only node owned by a document snapshot. */
export type Node<Kind extends NodeVariant = NodeVariant> =
  DeepReadonly<Kind> & {
    readonly [snapshotNode]: true
    readonly span: Readonly<Span>
    readonly children: readonly Node<Kind>[]
  }
