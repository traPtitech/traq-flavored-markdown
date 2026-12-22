export interface Plugin {
  readonly plugin: string
  readonly variant?: string
}

export function definePlugin<const Name extends string>(plugin: Name) {
  return Object.freeze({ plugin })
}

export function defineVariant<
  const Name extends string,
  const Variant extends string
>(base: { readonly plugin: Name }, variant: Variant) {
  return Object.freeze({ plugin: base.plugin, variant })
}
